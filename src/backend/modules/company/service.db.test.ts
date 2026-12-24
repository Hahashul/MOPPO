import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import type { UpdateCompanyInput } from "./schema";
import { getCompanyProfile, updateCompanyProfile } from "./service";

// Runs against the Neon test branch only (test/db-setup.ts); QA data is left there.

const tag = `qa${Date.now()}`;
const GSTIN = "27AAAAA0000A1Z5"; // made-up, valid format

async function makeCompany(label: string) {
  const company = await prisma.company.create({ data: { name: `QA ${label} ${tag}` } });
  const member = async (who: string, role: "OWNER" | "ADMIN" | "STAFF"): Promise<Ctx> => {
    const user = await prisma.user.create({ data: { name: `QA ${who}`, email: `${tag}-${label}-${who}@moppo.test`, passwordHash: "x" } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role } });
    return { companyId: company.id, userId: user.id, source: "USER" };
  };
  return { company, owner: await member("owner", "OWNER"), admin: await member("admin", "ADMIN"), staff: await member("staff", "STAFF") };
}

let A: Awaited<ReturnType<typeof makeCompany>>;
let B: Awaited<ReturnType<typeof makeCompany>>;
beforeAll(async () => {
  A = await makeCompany("a");
  B = await makeCompany("b");
});

const profile = async (ctx: Ctx) => {
  const r = await getCompanyProfile(ctx);
  if (!r.ok) throw new Error(r.error.message);
  return r.data;
};
const form = (p: Awaited<ReturnType<typeof profile>>, over: Partial<UpdateCompanyInput> = {}): UpdateCompanyInput => ({
  name: p.name,
  gstRegistration: "REGULAR",
  stateCode: "27",
  gstin: GSTIN,
  addressLine: p.addressLine ?? "",
  city: p.city ?? "",
  pincode: p.pincode ?? "",
  phone: p.phone ?? "",
  email: p.email ?? "",
  updatedAt: p.updatedAt,
  ...over,
});
const audits = (companyId: string) => prisma.auditLog.count({ where: { companyId, entity: "Company" } });

describe("company profile", () => {
  it("a new company is empty and incomplete; any member can read it", async () => {
    for (const ctx of [A.owner, A.admin, A.staff]) {
      const p = await profile(ctx);
      expect(p).toMatchObject({ gstRegistration: null, gstin: null, stateCode: null, stateName: null, complete: false });
    }
    expect((await profile(A.owner)).can.edit).toBe(true);
    expect((await profile(A.admin)).can.edit).toBe(true);
    expect((await profile(A.staff)).can.edit).toBe(false);
  });

  it("owner saves, the audit row has old and new values, and the version moves", async () => {
    const before = await profile(A.owner);
    const r = await updateCompanyProfile(A.owner, form(before, { city: "Surat", pincode: "395003", phone: "+91 98765 43210", email: "qa@moppo.test" }));
    expect(r.ok && r.data.changed).toBe(true);
    const saved = r.ok ? r.data.profile : null;
    expect(saved).toMatchObject({
      gstRegistration: "REGULAR", gstin: GSTIN, stateCode: "27", stateName: "Maharashtra", city: "Surat",
      pincode: "395003", phone: "+91 98765 43210", email: "qa@moppo.test", complete: true,
    });
    expect(saved?.updatedAt).not.toBe(before.updatedAt);
    const row = await prisma.auditLog.findFirst({ where: { companyId: A.company.id, entity: "Company" }, orderBy: { createdAt: "desc" } });
    expect(row).toMatchObject({
      action: "UPDATE", entityId: A.company.id, userId: A.owner.userId,
      oldValue: expect.objectContaining({ taxId: null, gstRegistration: null }),
      newValue: expect.objectContaining({ taxId: GSTIN, gstRegistration: "REGULAR", city: "Surat" }),
    });
  });

  it("the same values again change nothing: no audit row, same version", async () => {
    const p = await profile(A.owner);
    const n = await audits(A.company.id);
    const r = await updateCompanyProfile(A.owner, form(p));
    expect(r).toMatchObject({ ok: true, data: { changed: false } });
    expect(await audits(A.company.id)).toBe(n);
    expect((await profile(A.owner)).updatedAt).toBe(p.updatedAt);
  });

  it("invoice prefix and footer: saved in settings (prefix uppercase), audited, other settings kept, blank clears, bad prefix refused", async () => {
    await prisma.company.update({ where: { id: A.company.id }, data: { settings: { keepMe: "qa" } } });
    const p = await profile(A.owner);
    expect(p).toMatchObject({ invoicePrefix: null, invoiceFooter: null });
    const bad = await updateCompanyProfile(A.owner, form(p, { invoicePrefix: "TOO-LONG-1" }));
    expect(bad).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "invoicePrefix" } });
    // Four characters is over the 3-character limit: refused with the message, nothing saved.
    const four = await updateCompanyProfile(A.owner, form(p, { invoicePrefix: "QAB4" }));
    expect(four).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "invoicePrefix", message: "Use 1 to 3 letters or digits." } });
    expect(await updateCompanyProfile(A.owner, form(p, { invoiceFooter: "x".repeat(301) }))).toMatchObject({ ok: false, error: { field: "invoiceFooter" } });
    const dry = await updateCompanyProfile(A.owner, form(p, { invoicePrefix: "qa7", dryRun: true }));
    expect(dry).toMatchObject({ ok: true, data: { changed: true, profile: { invoicePrefix: "QA7" } } });
    expect((await profile(A.owner)).invoicePrefix).toBeNull();

    const n = await audits(A.company.id);
    const r = await updateCompanyProfile(A.admin, form(p, { invoicePrefix: " qa7 ", invoiceFooter: "Thank you" }));
    expect(r).toMatchObject({ ok: true, data: { changed: true, profile: { invoicePrefix: "QA7", invoiceFooter: "Thank you" } } });
    expect((await prisma.company.findUniqueOrThrow({ where: { id: A.company.id } })).settings).toEqual({ keepMe: "qa", invoicePrefix: "QA7", invoiceFooter: "Thank you" });
    expect(await audits(A.company.id)).toBe(n + 1);
    const row = await prisma.auditLog.findFirst({ where: { companyId: A.company.id, entity: "Company" }, orderBy: { createdAt: "desc" } });
    expect(row).toMatchObject({ newValue: { settings: { invoicePrefix: "QA7" } } });

    const same = await profile(A.owner);
    expect(await updateCompanyProfile(A.owner, form(same, { invoicePrefix: "QA7", invoiceFooter: "Thank you" }))).toMatchObject({ ok: true, data: { changed: false } });
    const cleared = await updateCompanyProfile(A.owner, form(same));
    expect(cleared).toMatchObject({ ok: true, data: { changed: true, profile: { invoicePrefix: null, invoiceFooter: null } } });
    expect((await prisma.company.findUniqueOrThrow({ where: { id: A.company.id } })).settings).toEqual({ keepMe: "qa" });
    expect(await updateCompanyProfile(A.staff, form(same, { invoicePrefix: "NO" }))).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("an old version gives STALE and changes nothing", async () => {
    const old = await profile(A.owner);
    expect((await updateCompanyProfile(A.admin, form(old, { name: `QA a ${tag} 2` }))).ok).toBe(true);
    const n = await audits(A.company.id);
    expect(await updateCompanyProfile(A.owner, form(old, { name: "QA lost edit" }))).toMatchObject({ ok: false, error: { code: "STALE" } });
    expect((await profile(A.owner)).name).toBe(`QA a ${tag} 2`);
    expect(await audits(A.company.id)).toBe(n);
  });

  it("two saves from the same version: one wins, one is STALE", async () => {
    const p = await profile(A.owner);
    const rs = await Promise.all([
      updateCompanyProfile(A.owner, form(p, { city: "Pune" })),
      updateCompanyProfile(A.admin, form(p, { city: "Nashik" })),
    ]);
    expect(rs.map((r) => (r.ok ? "ok" : r.error.code)).sort()).toEqual(["STALE", "ok"]);
  });

  it("STAFF, and an agent acting for STAFF, can read but not save (preview included)", async () => {
    const p = await profile(A.staff);
    const agent: Ctx = { ...A.staff, source: "AGENT", agentId: "moppo" };
    const n = await audits(A.company.id);
    for (const ctx of [A.staff, agent]) {
      for (const dryRun of [false, true]) {
        expect(await updateCompanyProfile(ctx, form(p, { city: "Hacked", dryRun }))).toEqual({
          ok: false,
          error: { code: "FORBIDDEN", message: "Only an owner or admin can change the company details." },
        });
      }
    }
    expect(await audits(A.company.id)).toBe(n);
    expect((await profile(A.owner)).city).not.toBe("Hacked");
  });

  it("a dry run shows the result and writes nothing; a bad input names its field", async () => {
    const p = await profile(A.owner);
    const n = await audits(A.company.id);
    const r = await updateCompanyProfile(A.owner, form(p, { city: "Dry", dryRun: true }));
    expect(r).toMatchObject({ ok: true, data: { changed: true, profile: { city: "Dry", updatedAt: p.updatedAt } } });
    expect((await profile(A.owner)).city).not.toBe("Dry");
    expect(await audits(A.company.id)).toBe(n);
    expect(await updateCompanyProfile(A.owner, form(p, { stateCode: "24" }))).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", field: "gstin" } });
  });

  it("Not registered saves without a GSTIN", async () => {
    const p = await profile(B.owner);
    const r = await updateCompanyProfile(B.owner, form(p, { gstRegistration: "UNREGISTERED", gstin: "", stateCode: "24" }));
    expect(r).toMatchObject({ ok: true, data: { profile: { gstRegistration: "UNREGISTERED", gstin: null, stateName: "Gujarat", complete: true } } });
  });

  it("company B can't read or change company A through A's ids, and a non-member is refused", async () => {
    const a = await profile(A.owner);
    const b = await profile(B.owner);
    expect(b.name).not.toBe(a.name);
    const outsider: Ctx = { companyId: A.company.id, userId: B.owner.userId, source: "USER" };
    expect(await getCompanyProfile(outsider)).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await updateCompanyProfile(outsider, form(a, { city: "Nope" }))).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect((await profile(A.owner)).city).not.toBe("Nope");
  });
});
