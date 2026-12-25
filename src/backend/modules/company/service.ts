import { Prisma, type Role } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import type { db } from "@/backend/database/db";
import { isManager } from "@/backend/lib/authorize";
import type { Ctx } from "@/backend/lib/ctx";
import { GST_STATES } from "@/backend/lib/gstin";
import { runService } from "@/backend/lib/service-run";
import { todayIst } from "@/backend/modules/payments/schema";
import {
  CompanyRefusal,
  invalidFrom,
  isProfileComplete,
  refuse,
  updateCompanyInput,
  type CompanyError,
  type CompanyProfile,
  type CompanyResult,
  type UpdateResult,
} from "./schema";

// The company profile (Settings > Company). Company isn't a tenant model, so
// every query here names ctx.companyId itself: this file is the only code that
// reads or writes Company rows, and it never touches another id.

type Db = ReturnType<typeof db>;

const run = <T>(ctx: Ctx, action: "company.read" | "company.update", work: (ctx: Ctx, client: Db, role: Role) => Promise<T>) =>
  runService<T, CompanyError>(ctx, action, { busy: refuse.busy(), retry: refuse.retry() }, work);

const select = {
  name: true, taxId: true, gstRegistration: true, stateCode: true, addressLine: true,
  city: true, pincode: true, phone: true, email: true, settings: true, updatedAt: true,
} satisfies Prisma.CompanySelect;
type Row = Prisma.CompanyGetPayload<{ select: typeof select }>;

async function load(client: Db, companyId: string): Promise<Row> {
  const row = await client.company.findUnique({ where: { id: companyId }, select });
  if (!row) throw new CompanyRefusal(refuse.notFound());
  return row;
}

const setting = (settings: unknown, key: string): string | null => {
  const v = (settings as Record<string, unknown> | null)?.[key];
  return typeof v === "string" && v ? v : null;
};

const toProfile = (c: Row, role: Role): CompanyProfile => ({
  name: c.name,
  gstRegistration: c.gstRegistration,
  gstin: c.taxId,
  stateCode: c.stateCode,
  stateName: c.stateCode ? (GST_STATES[c.stateCode] ?? null) : null,
  addressLine: c.addressLine,
  city: c.city,
  pincode: c.pincode,
  phone: c.phone,
  email: c.email,
  invoicePrefix: setting(c.settings, "invoicePrefix"),
  invoiceFooter: setting(c.settings, "invoiceFooter"),
  gstFiledUpTo: setting(c.settings, "gstFiledUpTo"),
  turnoverAbove5Cr: (c.settings as Record<string, unknown> | null)?.turnoverAbove5Cr === true,
  ewayBillLimit: setting(c.settings, "ewayBillLimit"),
  updatedAt: c.updatedAt.toISOString(),
  complete: isProfileComplete(c),
  can: { edit: isManager(role), delete: role === "OWNER" },
});

/** Any member can read the profile. */
export function getCompanyProfile(ctx: Ctx): Promise<CompanyResult<CompanyProfile>> {
  return run(ctx, "company.read", async (ctx, client, role) => toProfile(await load(client, ctx.companyId), role));
}

const blank = (v: string) => v || null;

/**
 * Saves the profile: owner or admin only, checked here. `updatedAt` is the
 * version the form was loaded with; an old one gives STALE. The same values
 * again change nothing and write no audit row, so a retry is harmless.
 * With dryRun it validates and shows the result without writing.
 */
export async function updateCompanyProfile(ctx: Ctx, input: unknown): Promise<CompanyResult<UpdateResult>> {
  const p = updateCompanyInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const v = p.data;

  return run(ctx, "company.update", async (ctx, client, role) => {
    const current = await load(client, ctx.companyId);
    if (current.updatedAt.getTime() !== new Date(v.updatedAt).getTime()) throw new CompanyRefusal(refuse.stale());

    const prefix = blank(v.invoicePrefix.toUpperCase());
    const footer = blank(v.invoiceFooter);
    // Other keys in settings stay as they are.
    const settings: Prisma.JsonObject = { ...((current.settings as Prisma.JsonObject | null) ?? {}), invoicePrefix: prefix, invoiceFooter: footer };
    if (!prefix) delete settings.invoicePrefix;
    if (!footer) delete settings.invoiceFooter;
    if (v.gstFiledUpTo !== undefined) {
      // Only a finished month can be filed; a later one would stop today's invoices.
      if (v.gstFiledUpTo >= todayIst().slice(0, 7)) throw new CompanyRefusal(refuse.filedMonth());
      if (v.gstFiledUpTo) settings.gstFiledUpTo = v.gstFiledUpTo;
      else delete settings.gstFiledUpTo;
    }
    if (v.turnoverAbove5Cr !== undefined) {
      if (v.turnoverAbove5Cr) settings.turnoverAbove5Cr = true;
      else delete settings.turnoverAbove5Cr;
    }
    if (v.ewayBillLimit !== undefined) {
      if (v.ewayBillLimit) settings.ewayBillLimit = v.ewayBillLimit;
      else delete settings.ewayBillLimit;
    }
    const next = {
      name: v.name,
      taxId: blank(v.gstin),
      gstRegistration: v.gstRegistration,
      stateCode: v.stateCode,
      addressLine: blank(v.addressLine),
      city: blank(v.city),
      pincode: blank(v.pincode),
      phone: blank(v.phone),
      email: blank(v.email),
      settings,
    };
    const { updatedAt, ...before } = current;
    const changed = (Object.keys(next) as (keyof typeof next)[]).some((k) =>
      k === "settings" ? JSON.stringify(next.settings) !== JSON.stringify(before.settings ?? {}) : next[k] !== before[k]
    );
    if (!changed) return { profile: toProfile(current, role), changed: false };
    if (v.dryRun) return { profile: toProfile({ ...current, ...next }, role), changed: true };

    const saved = await client.$transaction(async (tx) => {
      // The version check is part of the write: a save that lost a race changes nothing.
      const res = await tx.company.updateMany({ where: { id: ctx.companyId, updatedAt }, data: next });
      if (res.count === 0) throw new CompanyRefusal(refuse.stale());
      await writeAudit(tx, {
        companyId: ctx.companyId,
        userId: ctx.userId,
        entity: "Company",
        entityId: ctx.companyId,
        action: "UPDATE",
        oldValue: before,
        newValue: next,
      });
      return load(tx as unknown as Db, ctx.companyId);
    });
    return { profile: toProfile(saved, role), changed: true };
  });
}
