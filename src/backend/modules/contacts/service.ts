import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import { db } from "@/backend/database/db";
import { containsText, isActiveWhere, sortOrderBy } from "@/backend/lib/filters";
import { sameJson } from "@/backend/lib/json";
import { guardCustomValues, validateCustomValues } from "@/backend/modules/custom-fields/service";
import {
  contactSchema,
  type ContactFormValues,
  type ContactResult,
} from "./schema";

export const PAGE_SIZE = 25;

export type ContactFilters = {
  q?: string;
  type?: string; // "customer" | "supplier" | ""
  status?: string; // "active" (default) | "archived" | "all"
  sort?: string; // "name_asc" (default) | "name_desc" | "newest" | "oldest"
  page?: number;
};

/** What the list's search box matches; global search uses the same. */
export const contactMatches = (q: string): Prisma.ContactWhereInput[] => [
  { name: containsText(q) },
  { code: containsText(q) },
  { phone: containsText(q) },
  { email: containsText(q) },
];

export async function listContacts(companyId: string, f: ContactFilters) {
  const where: Prisma.ContactWhereInput = isActiveWhere(f.status);

  const q = f.q?.trim();
  if (q) {
    where.OR = contactMatches(q);
  }

  if (f.type === "customer") where.type = { in: ["CUSTOMER", "BOTH"] };
  if (f.type === "supplier") where.type = { in: ["SUPPLIER", "BOTH"] };

  const page = Math.max(1, Math.floor(f.page ?? 1));
  const client = db(companyId);

  const [contacts, total] = await Promise.all([
    client.contact.findMany({
      where,
      orderBy: sortOrderBy(f.sort, "name"),
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    client.contact.count({ where }),
  ]);

  return {
    contacts,
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function getContact(companyId: string, id: string) {
  return db(companyId).contact.findFirst({ where: { id } });
}

type Parsed = ReturnType<typeof contactSchema.parse>;

type Address = { line1: string; city: string; state: string; pincode: string };

// Money is stored at the column's scale, never as a float.
function toData(p: Parsed) {
  const hasAddress = p.addressLine || p.city || p.state || p.pincode;
  const address: Address | null = hasAddress
    ? { line1: p.addressLine, city: p.city, state: p.state, pincode: p.pincode }
    : null;
  return {
    type: p.type,
    name: p.name,
    code: p.code || null,
    phone: p.phone || null,
    email: p.email ? p.email.toLowerCase() : null,
    taxId: p.taxId || null,
    segment: p.segment || null,
    creditLimit: new Prisma.Decimal(p.type === "SUPPLIER" ? 0 : p.creditLimit).toDecimalPlaces(2),
    address,
  };
}

type SnapshotRow = ReturnType<typeof toData> & {
  id: string;
  isActive: boolean;
  customFields?: unknown;
};

// Audit rows keep plain strings and JSON, so the log stays readable and stable.
function snapshot(c: SnapshotRow): Prisma.InputJsonValue {
  return {
    id: c.id,
    type: c.type,
    name: c.name,
    code: c.code,
    phone: c.phone,
    email: c.email,
    taxId: c.taxId,
    segment: c.segment,
    creditLimit: c.creditLimit.toString(),
    address: c.address as Prisma.InputJsonValue | null,
    isActive: c.isActive,
    customFields: (c.customFields ?? {}) as Prisma.InputJsonValue,
  } as Prisma.InputJsonValue;
}

// A P2002 (duplicate code) is thrown on to the action, which shows
// "That code is already used by another contact."
export async function createContact(
  companyId: string,
  input: ContactFormValues,
  custom: Record<string, unknown>,
  userId: string
): Promise<ContactResult> {
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => i.message) };
  }

  const cv = await validateCustomValues(companyId, "CONTACT", custom);
  if (!cv.ok) return { errors: cv.errors };

  const data = toData(parsed.data);
  const created = await db(companyId).$transaction(async (tx) => {
    await guardCustomValues(tx, companyId, "CONTACT", cv.values);
    const contact = await tx.contact.create({
      data: {
        companyId,
        ...data,
        address: data.address ?? Prisma.DbNull,
        customFields: cv.values as Prisma.InputJsonObject,
      },
    });
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Contact",
      entityId: contact.id,
      action: "CREATE",
      newValue: snapshot({ ...data, id: contact.id, isActive: true, customFields: cv.values }),
    });
    return contact;
  });
  return { ok: true, id: created.id };
}

export async function updateContact(
  companyId: string,
  id: string,
  input: ContactFormValues,
  custom: Record<string, unknown>,
  userId: string
): Promise<ContactResult> {
  const parsed = contactSchema.safeParse(input);
  if (!parsed.success) {
    return { errors: parsed.error.issues.map((i) => i.message) };
  }

  const client = db(companyId);
  const existing = await client.contact.findFirst({ where: { id } });
  if (!existing) return { errors: ["Contact not found."] };

  // Values of hidden custom fields are kept as they are.
  const cv = await validateCustomValues(
    companyId,
    "CONTACT",
    custom,
    (existing.customFields ?? {}) as Record<string, unknown>
  );
  if (!cv.ok) return { errors: cv.errors };

  const data = toData(parsed.data);
  const before = snapshot({
    ...existing,
    address: (existing.address ?? null) as Address | null,
  });
  const after = snapshot({
    ...data,
    id,
    isActive: existing.isActive,
    customFields: cv.values,
  });

  // Nothing changed: report success and write no audit row.
  if (sameJson(before, after)) return { ok: true, id };

  await client.$transaction(async (tx) => {
    await guardCustomValues(tx, companyId, "CONTACT", cv.values);
    const res = await tx.contact.updateMany({
      where: { id },
      data: {
        ...data,
        address: data.address ?? Prisma.DbNull,
        customFields: cv.values as Prisma.InputJsonObject,
      },
    });
    if (res.count === 0) throw new Error("Contact not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Contact",
      entityId: id,
      action: "UPDATE",
      oldValue: before,
      newValue: after,
    });
  });
  return { ok: true, id };
}

// Archiving hides a contact but keeps it for old records; deleteContact removes it.
export async function setContactActive(
  companyId: string,
  id: string,
  isActive: boolean,
  userId: string
) {
  const client = db(companyId);
  const existing = await client.contact.findFirst({ where: { id } });
  if (!existing) throw new Error("Contact not found.");
  if (existing.isActive === isActive) return;

  const snap = (active: boolean) =>
    snapshot({
      ...existing,
      address: (existing.address ?? null) as Address | null,
      isActive: active,
    });

  await client.$transaction(async (tx) => {
    const res = await tx.contact.updateMany({ where: { id }, data: { isActive } });
    if (res.count === 0) throw new Error("Contact not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Contact",
      entityId: id,
      action: isActive ? "ACTIVATE" : "ARCHIVE",
      oldValue: snap(existing.isActive),
      newValue: snap(isActive),
    });
  });
}

// Permanent, for active and archived contacts alike. Refused once a supplier
// bill uses the contact (the bill keeps its supplier); archive it instead. The
// foreign key also blocks a bill written between the check and the delete.
export async function deleteContact(
  companyId: string,
  id: string,
  userId: string
): Promise<ContactResult> {
  const client = db(companyId);
  const existing = await client.contact.findFirst({ where: { id } });
  if (!existing) return { errors: ["Contact not found."] };
  if (await client.purchase.count({ where: { supplierId: id } })) {
    return { errors: ["This contact is used by purchase bills. Archive it instead."] };
  }
  if (await client.sale.count({ where: { contactId: id } })) {
    return { errors: ["This contact is used by sales invoices. Archive it instead."] };
  }
  if (await client.payment.count({ where: { contactId: id } })) {
    return { errors: ["This contact has payments. Archive it instead."] };
  }
  if (await client.openingDue.count({ where: { contactId: id } })) {
    return { errors: ["This contact has old balances. Archive it instead."] };
  }
  if (await client.note.count({ where: { contactId: id } })) {
    return { errors: ["This contact is used by credit or debit notes. Archive it instead."] };
  }
  if (await client.quotation.count({ where: { contactId: id } })) {
    return { errors: ["This contact is used by quotations. Archive it instead."] };
  }
  if (await client.purchaseOrder.count({ where: { supplierId: id } })) {
    return { errors: ["This contact is used by purchase orders. Archive it instead."] };
  }
  if (await client.challan.count({ where: { contactId: id } })) {
    return { errors: ["This contact is used by delivery challans. Archive it instead."] };
  }

  await client.$transaction(async (tx) => {
    const res = await tx.contact.deleteMany({ where: { id } });
    if (res.count === 0) throw new Error("Contact not found.");
    await writeAudit(tx, {
      companyId,
      userId,
      entity: "Contact",
      entityId: id,
      action: "DELETE",
      oldValue: snapshot({ ...existing, address: (existing.address ?? null) as Address | null }),
    });
  });
  return { ok: true, id };
}
