import { Prisma } from "@prisma/client";
import { writeAudit } from "@/backend/database/audit";
import { db, prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { runService } from "@/backend/lib/service-run";
import {
  CompanyRefusal,
  deleteCompanyInput,
  invalidFrom,
  refuse,
  type CompanyError,
  type CompanyResult,
  type DeletedCompany,
  type DeleteResult,
} from "./schema";

// Delete company and its 30-day undo (docs/T12_PLAN.md section 13). Delete only hides:
// wipe.ts erases. A deleted company has no sessions and no authorize(), so reading
// and restoring one check the owner here.

const UNDO_MS = 30 * 24 * 60 * 60 * 1000;
const restoreUntil = (deletedAt: Date) => new Date(deletedAt.getTime() + UNDO_MS).toISOString();

type State = { name: string; deletedAt: Date | null; owner: boolean };

/** The company and whether this person is its active owner, locked until the transaction ends. */
async function lock(tx: Prisma.TransactionClient, companyId: string, userId: string): Promise<State | null> {
  const [company] = await tx.$queryRaw<{ name: string; deletedAt: Date | null }[]>`
    SELECT name, "deletedAt" FROM "Company" WHERE id = ${companyId} FOR NO KEY UPDATE`;
  if (!company) return null;
  const owner = await tx.membership.findFirst({
    where: { companyId, userId, role: "OWNER", user: { isActive: true } },
    select: { id: true },
  });
  return { ...company, owner: !!owner };
}

const notOwner = () => new CompanyRefusal({ code: "FORBIDDEN", message: "Only an owner can delete the company." });

export async function deleteCompany(ctx: Ctx, input: unknown): Promise<CompanyResult<DeleteResult>> {
  const p = deleteCompanyInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };

  return runService<DeleteResult, CompanyError>(ctx, "company.delete", { busy: refuse.busy(), retry: refuse.retry() }, async (ctx) =>
    prisma.$transaction(async (tx) => {
      const c = await lock(tx, ctx.companyId, ctx.userId);
      if (!c?.owner) throw notOwner(); // demoted since authorize()
      if (c.deletedAt) return { restoreUntil: restoreUntil(c.deletedAt) };
      if (p.data.confirmName.trim() !== c.name.trim()) throw new CompanyRefusal(refuse.nameMismatch());

      const deletedAt = new Date();
      await tx.company.update({ where: { id: ctx.companyId }, data: { deletedAt, deletedById: ctx.userId } });
      await writeAudit(tx, {
        companyId: ctx.companyId, userId: ctx.userId, entity: "Company", entityId: ctx.companyId, action: "DELETE",
      });
      return { restoreUntil: restoreUntil(deletedAt) };
    })
  );
}

/** For /restore. null unless this person owns this company and it can still be restored. */
export async function getDeletedCompany(companyId: string, userId: string): Promise<DeletedCompany | null> {
  const member = await db(companyId).membership.findFirst({
    where: { userId, role: "OWNER", user: { isActive: true } },
    select: { company: { select: { name: true, deletedAt: true } } },
  });
  const c = member?.company;
  if (!c?.deletedAt || Date.now() - c.deletedAt.getTime() >= UNDO_MS) return null;
  return { name: c.name, deletedAt: c.deletedAt.toISOString(), restoreUntil: restoreUntil(c.deletedAt) };
}

export async function restoreCompany(companyId: string, userId: string): Promise<CompanyResult<{ done: true }>> {
  try {
    await prisma.$transaction(async (tx) => {
      const c = await lock(tx, companyId, userId);
      // No row: erased while this page was open.
      if (!c) throw new CompanyRefusal(refuse.erased());
      if (!c.owner) throw new CompanyRefusal({ code: "FORBIDDEN", message: "Only an owner can restore the company." });
      if (!c.deletedAt) return; // already restored
      if (Date.now() - c.deletedAt.getTime() >= UNDO_MS) throw new CompanyRefusal(refuse.erased());
      await tx.company.update({ where: { id: companyId }, data: { deletedAt: null, deletedById: null } });
      await writeAudit(tx, { companyId, userId, entity: "Company", entityId: companyId, action: "RESTORE" });
    });
    return { ok: true, data: { done: true } };
  } catch (e) {
    if (e instanceof CompanyRefusal) return { ok: false, error: e.error };
    console.error("restore company failed:", e);
    return { ok: false, error: refuse.busy() };
  }
}
