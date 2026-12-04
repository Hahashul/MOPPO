import { Prisma, type CustomFieldEntity } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import { db, prisma } from "@/backend/database/db";
import { sortKeys, sortOrderBy, type SortKey } from "@/backend/lib/filters";
import { plainDecimal } from "@/backend/lib/numbers";
import {
  createFieldSchema,
  fieldSortSchema,
  updateFieldSchema,
  type CreateFieldInput,
  type UpdateFieldInput,
} from "./schema";

function makeKey(label: string) {
  const base = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return /^[a-z]/.test(base) ? base : `f_${base || "field"}`;
}

const fieldSnap = (f: {
  label: string; type: string; options: unknown; isRequired: boolean; showInList: boolean; isActive: boolean;
}) =>
  ({
    label: f.label, type: f.type, options: f.options ?? null,
    isRequired: f.isRequired, showInList: f.showInList, isActive: f.isActive,
  }) as Prisma.InputJsonValue;

export async function listFields(
  companyId: string,
  entity: CustomFieldEntity,
  opts: { includeHidden?: boolean } = {}
) {
  return db(companyId).customFieldDefinition.findMany({
    where: { entity, ...(opts.includeHidden ? {} : { isActive: true }) },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

// Both entities, hidden included, in one query (used by the settings page).
export async function listAllFields(companyId: string) {
  return db(companyId).customFieldDefinition.findMany({
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function createField(companyId: string, input: CreateFieldInput, userId: string) {
  const data = createFieldSchema.parse(input);
  const client = db(companyId);

  const existing = await client.customFieldDefinition.findMany({
    where: { entity: data.entity },
    select: { key: true, label: true, sortOrder: true },
  });
  if (existing.some((f) => f.label.toLowerCase() === data.label.toLowerCase())) {
    throw new Error("A field with this name already exists.");
  }
  const taken = new Set(existing.map((f) => f.key));

  const base = makeKey(data.label);
  let key = base;
  let n = 2;
  while (taken.has(key)) key = `${base}_${n++}`;

  const sortOrder = existing.reduce((m, f) => Math.max(m, f.sortOrder), -1) + 1;

  return prisma.$transaction(async (tx) => {
    const field = await tx.customFieldDefinition.create({
    data: {
      companyId,
      entity: data.entity,
      key,
      label: data.label,
      type: data.type,
      options: data.type === "SELECT" ? data.options : undefined,
      isRequired: data.isRequired,
      showInList: data.showInList,
      sortOrder,
    },
    });
    await writeAudit(tx, {
      companyId, userId, entity: "CustomFieldDefinition", entityId: field.id,
      action: "CREATE", newValue: fieldSnap(field),
    });
    await applySort(tx, companyId, data.entity, userId);
    return field;
  });
}

export async function updateField(
  companyId: string,
  id: string,
  input: UpdateFieldInput,
  userId: string
) {
  const data = updateFieldSchema.parse(input);
  const client = db(companyId);

  const field = await client.customFieldDefinition.findFirst({ where: { id } });
  if (!field) throw new Error("Field not found.");
  if (field.type === "SELECT" && (!data.options || data.options.length === 0)) {
    throw new Error("Add at least one option for a dropdown.");
  }
  const others = await client.customFieldDefinition.findMany({
    where: { entity: field.entity, NOT: { id } },
    select: { label: true },
  });
  if (others.some((f) => f.label.toLowerCase() === data.label.toLowerCase())) {
    throw new Error("A field with this name already exists.");
  }

  const changes = {
    label: data.label,
    options: field.type === "SELECT" ? data.options : undefined,
    isRequired: data.isRequired,
    showInList: data.showInList,
  };
  await prisma.$transaction(async (tx) => {
    await tx.customFieldDefinition.updateMany({ where: { id, companyId }, data: changes });
    await writeAudit(tx, {
      companyId, userId, entity: "CustomFieldDefinition", entityId: id, action: "UPDATE",
      oldValue: fieldSnap(field),
      newValue: fieldSnap({ ...field, ...changes, options: changes.options ?? field.options }),
    });
    if (changes.label !== field.label) {
      await applySort(tx, companyId, field.entity, userId);
    }
  });
}

// Hide or show. Hidden fields keep their saved values.
export async function setFieldActive(
  companyId: string,
  id: string,
  isActive: boolean,
  userId: string
) {
  const client = db(companyId);
  const field = await client.customFieldDefinition.findFirst({ where: { id } });
  if (!field) throw new Error("Field not found.");
  if (field.isActive === isActive) return;
  await client.$transaction(async (tx) => {
    await tx.customFieldDefinition.updateMany({ where: { id }, data: { isActive } });
    await writeAudit(tx, {
      companyId, userId, entity: "CustomFieldDefinition", entityId: id,
      action: isActive ? "ACTIVATE" : "ARCHIVE",
      oldValue: fieldSnap(field), newValue: fieldSnap({ ...field, isActive }),
    });
  });
}

// Permanent. Refused while any record still has a value saved in the field, so
// no data is lost; hide the field instead. An empty Yes/No box (false) does not
// count as a value. Leftover empty keys are cleaned up with the definition.
export async function deleteField(companyId: string, id: string, userId: string) {
  const field = await db(companyId).customFieldDefinition.findFirst({
    where: { id },
  });
  if (!field) throw new Error("Field not found.");

  const table = Prisma.raw(field.entity === "CONTACT" ? '"Contact"' : '"Item"');

  await prisma.$transaction(async (tx) => {
    // Waits for this company's open contact/item saves and holds new ones until
    // commit, so no value lands between the "in use" count and the key removal.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${fieldLock(companyId, field.entity)})`;
    const used = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM ${table}
      WHERE "companyId" = ${companyId}
        AND "customFields" ->> ${field.key} IS NOT NULL
        AND "customFields" ->> ${field.key} NOT IN ('false', '')
    `;
    const inUse = Number(used[0]?.n ?? 0);
    if (inUse > 0) {
      const what = field.entity === "ITEM" ? "item" : "contact";
      throw new Error(
        `This field has a value saved on ${inUse} ${inUse === 1 ? what : what + "s"}. Hide it instead.`
      );
    }
    const deleted = await tx.customFieldDefinition.deleteMany({
      where: { id, companyId, entity: field.entity },
    });
    if (deleted.count === 0) throw new Error("Field not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "CustomFieldDefinition",
      entityId: id,
      action: "DELETE",
      oldValue: {
        entity: field.entity,
        key: field.key,
        label: field.label,
        type: field.type,
        options: (field.options ?? null) as Prisma.InputJsonValue | null,
        isRequired: field.isRequired,
        isActive: field.isActive,
      } as Prisma.InputJsonValue,
    });

    await tx.$executeRaw`
      UPDATE ${table}
      SET "customFields" = "customFields" - ${field.key}::text
      WHERE "companyId" = ${companyId}
        AND jsonb_exists("customFields", ${field.key})
    `;
  });
}

type Tx = Prisma.TransactionClient;

// One lock per company and entity: deleteField holds it alone, saves share it.
const fieldLock = (companyId: string, entity: CustomFieldEntity) =>
  Prisma.sql`hashtextextended(${`custom-fields:${companyId}:${entity}`}, 0)`;

/**
 * Call inside a contact or item write transaction, before the write. Waits for a
 * running deleteField, then refuses values for a field deleted since they were
 * validated, so no orphan value is saved (a later field with the same label
 * would get the same key and show it again).
 */
export async function guardCustomValues(
  tx: Pick<Tx, "$executeRaw" | "$queryRaw">,
  companyId: string,
  entity: CustomFieldEntity,
  values: Record<string, unknown>
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(${fieldLock(companyId, entity)})`;
  const defs = await tx.$queryRaw<{ key: string }[]>`
    SELECT key FROM "CustomFieldDefinition"
    WHERE "companyId" = ${companyId} AND entity::text = ${entity}
  `;
  const known = new Set(defs.map((d) => d.key));
  if (Object.keys(values).some((k) => !known.has(k))) {
    throw new Error("A custom field was just deleted. Reload the page and try again.");
  }
}

// The saved sort per entity lives in Company.settings.customFieldSort.
function sortFrom(settings: unknown, entity: CustomFieldEntity): SortKey | null {
  const saved = (settings as { customFieldSort?: Record<string, unknown> } | null)
    ?.customFieldSort?.[entity];
  const r = sortKeys.safeParse(saved);
  return r.success ? r.data : null;
}

/** The sort chosen on the Custom fields screen per entity; null = "Custom order". */
export async function getFieldSorts(companyId: string) {
  const c = await prisma.company.findUnique({
    where: { id: companyId },
    select: { settings: true },
  });
  return { CONTACT: sortFrom(c?.settings, "CONTACT"), ITEM: sortFrom(c?.settings, "ITEM") };
}

/**
 * Rewrites sortOrder of all the entity's fields (hidden ones too) to match the
 * saved sort, or `sort` when given. No saved sort: the order is left as it is.
 * Only fields whose position changed are written, in one update, with one audit
 * row each.
 */
async function applySort(
  tx: Tx,
  companyId: string,
  entity: CustomFieldEntity,
  userId: string,
  sort?: SortKey
) {
  if (!sort) {
    const c = await tx.company.findUnique({ where: { id: companyId }, select: { settings: true } });
    const saved = sortFrom(c?.settings, entity);
    if (!saved) return;
    sort = saved;
  }
  const fields = await tx.customFieldDefinition.findMany({
    where: { companyId, entity },
    orderBy: sortOrderBy(sort, "label"),
    select: { id: true, label: true, sortOrder: true },
  });
  // Labels sort case-insensitively (alpha, Bravo); the column itself sorts byte-wise.
  if (sort === "name_asc" || sort === "name_desc") {
    const dir = sort === "name_asc" ? 1 : -1;
    fields.sort((a, b) =>
      dir * (a.label.localeCompare(b.label, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : 1))
    );
  }
  const moved = fields.flatMap((f, pos) => (f.sortOrder === pos ? [] : [{ f, pos }]));
  if (moved.length === 0) return;

  const rows = Prisma.join(
    moved.map(({ f, pos }) => Prisma.sql`(${f.id}::text, ${pos}::int)`)
  );
  await tx.$executeRaw`
    UPDATE "CustomFieldDefinition" AS f
    SET "sortOrder" = v.pos
    FROM (VALUES ${rows}) AS v(id, pos)
    WHERE f.id = v.id
      AND f."companyId" = ${companyId}
      AND f.entity = ${entity}::"CustomFieldEntity"
  `;
  for (const { f, pos } of moved) {
    await writeAudit(tx, {
      companyId, userId, entity: "CustomFieldDefinition", entityId: f.id, action: "UPDATE",
      oldValue: { label: f.label, sortOrder: f.sortOrder },
      newValue: { label: f.label, sortOrder: pos },
    });
  }
}

/**
 * Saves the chosen sort for one entity and reorders its fields to match, in one
 * transaction. Forms follow sortOrder, so they show the same order.
 */
export async function setFieldSort(
  companyId: string,
  entityInput: string,
  sortInput: string,
  userId: string
) {
  const { entity, sort } = fieldSortSchema.parse({ entity: entityInput, sort: sortInput });

  await prisma.$transaction(async (tx) => {
    const c = await tx.company.findUnique({ where: { id: companyId }, select: { settings: true } });
    const old = sortFrom(c?.settings, entity);
    if (old !== sort) {
      // One statement, so other settings keys are never overwritten.
      await tx.$executeRaw`
        UPDATE "Company"
        SET settings = settings || jsonb_build_object('customFieldSort',
          COALESCE(settings->'customFieldSort', '{}'::jsonb)
            || jsonb_build_object(${entity}::text, ${sort}::text))
        WHERE id = ${companyId}
      `;
      await writeAudit(tx, {
        companyId, userId, entity: "Company", entityId: companyId, action: "UPDATE",
        oldValue: { customFieldSort: { [entity]: old } },
        newValue: { customFieldSort: { [entity]: sort } },
      });
    }
    await applySort(tx, companyId, entity, userId, sort);
  });
}

export type CustomValues = Record<string, string | number | boolean | null>;

/**
 * Checks submitted custom values against this company's active field definitions.
 * `existing` is the record's current values: values of hidden fields are kept untouched.
 * Returns the merged values to save, or a list of error messages.
 */
export async function validateCustomValues(
  companyId: string,
  entity: CustomFieldEntity,
  input: Record<string, unknown>,
  existing: Record<string, unknown> = {}
): Promise<
  { ok: true; values: Record<string, unknown> } | { ok: false; errors: string[] }
> {
  const fields = await listFields(companyId, entity);
  const values: Record<string, unknown> = { ...existing };
  const errors: string[] = [];

  for (const f of fields) {
    const raw = input[f.key];
    const empty =
      raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "");

    if (f.type === "BOOLEAN") {
      values[f.key] = raw === true || raw === "true" || raw === "on";
      continue;
    }

    if (empty) {
      if (f.isRequired) errors.push(`${f.label} is required.`);
      delete values[f.key];
      continue;
    }

    if (f.type === "TEXT") {
      const s = String(raw).trim();
      if (s.length > 500) errors.push(`${f.label} is too long.`);
      else values[f.key] = s;
    } else if (f.type === "NUMBER") {
      const n = Number(plainDecimal(raw));
      if (!Number.isFinite(n)) errors.push(`${f.label} must be a number.`);
      else values[f.key] = n;
    } else if (f.type === "DATE") {
      // A real calendar day only: "2026-02-31" parses (it rolls over to March),
      // so the parsed date must print back as the same text.
      const s = String(raw);
      const day = new Date(`${s}T00:00:00Z`);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
        Number.isNaN(day.getTime()) ||
        day.toISOString().slice(0, 10) !== s
      ) {
        errors.push(`${f.label} must be a valid date.`);
      } else values[f.key] = s;
    } else if (f.type === "SELECT") {
      const opts = Array.isArray(f.options) ? (f.options as string[]) : [];
      const s = String(raw);
      if (!opts.includes(s)) errors.push(`${f.label} has an invalid choice.`);
      else values[f.key] = s;
    }
  }

  return errors.length ? { ok: false, errors } : { ok: true, values };
}