import type { Prisma, Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import { NO_PASSWORD_HASH, readLink, signLink } from "@/backend/auth/link";
import { writeAudit } from "@/backend/database/audit";
import { db, prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import { runService } from "@/backend/lib/service-run";
import {
  addMemberInput, changeRoleInput, invalidFrom, newLinkInput, refuse, removeMemberInput, setAccessInput, setPasswordInput, TeamRefusal,
  type MemberStatus, type MemberWithLink, type TeamChange, type TeamList, type TeamMember, type TeamResult,
} from "./schema";

// Every write to a User here goes through a Membership in ctx.companyId first: User has
// no company id, so db(companyId) does not protect it (docs/T12_PLAN.md 6.5).

const run = <T>(ctx: Ctx, work: (ctx: Ctx) => Promise<T>) =>
  runService(ctx, "people.manage", { busy: refuse.busy(), retry: refuse.retry() }, work);

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
type Row = { userId: string; role: Role; createdAt: Date; user: { name: string; email: string; isActive: boolean; passwordHash: string } };

const withUser = { user: { select: { name: true, email: true, isActive: true, passwordHash: true } } } as const;

/** An owner who can sign in: not turned off, and has chosen a password. */
const workingOwner = { role: "OWNER", user: { isActive: true, passwordHash: { not: NO_PASSWORD_HASH } } } satisfies Prisma.MembershipWhereInput;

const statusOf = (u: Row["user"]): MemberStatus => (!u.isActive ? "OFF" : u.passwordHash === NO_PASSWORD_HASH ? "INVITED" : "ACTIVE");

function memberView(m: Row, you: string, owners: string[]): TeamMember {
  const isYou = m.userId === you;
  const lastOwner = owners.length === 1 && owners[0] === m.userId;
  const active = m.user.isActive;
  return {
    userId: m.userId,
    name: m.user.name,
    email: m.user.email,
    role: m.role,
    status: statusOf(m.user),
    isYou,
    addedAt: m.createdAt.toISOString(),
    can: { changeRole: !lastOwner, turnOff: active && !isYou && !lastOwner, turnOn: !active, newLink: active && !isYou, remove: m.user.passwordHash === NO_PASSWORD_HASH && !isYou },
    lockedReason: lastOwner ? refuse.lastOwner().message : null,
  };
}

const ownerIds = async (tx: Tx, companyId: string) =>
  (await tx.membership.findMany({ where: { companyId, ...workingOwner }, select: { userId: true } })).map((o) => o.userId);

async function viewOf(tx: Tx, ctx: Ctx, userId: string): Promise<TeamMember> {
  const m = await tx.membership.findFirstOrThrow({ where: { companyId: ctx.companyId, userId }, include: withUser });
  return memberView(m, ctx.userId, await ownerIds(tx, ctx.companyId));
}

/**
 * One change to the team. The company row is locked first, so changes queue, and the caller's
 * role is read again after it: someone demoted while waiting is refused, and two owners can't
 * demote each other.
 */
function change<T>(ctx: Ctx, work: (tx: Tx) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${ctx.companyId} FOR NO KEY UPDATE`;
    const caller = await tx.membership.findFirst({
      where: { companyId: ctx.companyId, userId: ctx.userId, role: "OWNER", user: { isActive: true } },
      select: { id: true },
    });
    if (!caller) throw new TeamRefusal({ code: "FORBIDDEN", message: "Only an owner can manage people." });
    return work(tx);
  });
}

/** The person on this team. Refused when not here, or also in another company (one company per person in V1). */
async function target(tx: Tx, ctx: Ctx, userId: string): Promise<Row> {
  const rows = await tx.membership.findMany({ where: { userId }, include: withUser });
  const [m] = rows;
  if (rows.length !== 1 || m.companyId !== ctx.companyId) throw new TeamRefusal(refuse.notFound());
  return m;
}

const audit = (tx: Tx, ctx: Ctx, userId: string, action: "CREATE" | "UPDATE" | "ACTIVATE" | "ARCHIVE" | "LINK" | "DELETE", values: { oldValue?: Prisma.InputJsonValue; newValue?: Prisma.InputJsonValue } = {}) =>
  writeAudit(tx, { companyId: ctx.companyId, userId: ctx.userId, entity: "Membership", entityId: userId, action, ...values });

// shortcut: counted in memory per server instance, like the export limit; a database counter comes with the pilot-gate rate limits.
const INVITES_PER_HOUR = 20;
const invites = new Map<string, number[]>();
function countInvite(userId: string, now = Date.now()) {
  const recent = (invites.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= INVITES_PER_HOUR) throw new TeamRefusal(refuse.tooMany());
  invites.set(userId, [...recent, now]);
}

// ---------- Read ----------

export function listTeam(ctx: Ctx): Promise<TeamResult<TeamList>> {
  return run(ctx, async (ctx) => {
    const client = db(ctx.companyId);
    const [rows, log] = await Promise.all([
      client.membership.findMany({ include: withUser, orderBy: [{ user: { name: "asc" } }, { userId: "asc" }] }),
      client.auditLog.findMany({ where: { entity: "Membership" }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 20 }),
    ]);
    const owners = rows.filter((m) => m.role === "OWNER" && statusOf(m.user) === "ACTIVE").map((m) => m.userId);
    const names = new Map(rows.map((m) => [m.userId, m.user.name]));
    const KIND = { CREATE: "ADDED", UPDATE: "ROLE", ARCHIVE: "OFF", ACTIVATE: "ON", LINK: "LINK", JOIN: "JOINED", DELETE: "REMOVED" } as const;
    const roleIn = (v: Prisma.JsonValue) => (v as { role?: Role } | null)?.role ?? null;
    // A removed person has no row left: the name is in what was logged about them.
    const logged = new Map(log.flatMap((a) => {
      const name = ((a.newValue ?? a.oldValue) as { name?: string } | null)?.name;
      return name ? [[a.entityId, name] as const] : [];
    }));
    const changes: TeamChange[] = log.map((a) => ({
      id: a.id,
      at: a.createdAt.toISOString(),
      byName: (a.userId && names.get(a.userId)) || null,
      personName: names.get(a.entityId ?? "") ?? logged.get(a.entityId) ?? "Someone",
      kind: KIND[a.action as keyof typeof KIND],
      from: roleIn(a.oldValue),
      to: roleIn(a.newValue),
    }));
    return { members: rows.map((m) => memberView(m, ctx.userId, owners)), changes };
  });
}

// ---------- Change ----------

export async function addMember(ctx: Ctx, input: unknown): Promise<TeamResult<MemberWithLink>> {
  const p = addMemberInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { name, email, role } = p.data;
  return run(ctx, async (ctx) => {
    countInvite(ctx.userId);
    try {
      const member = await change(ctx, async (tx) => {
        const user = await tx.user.create({ data: { name, email, passwordHash: NO_PASSWORD_HASH } });
        await tx.membership.create({ data: { userId: user.id, companyId: ctx.companyId, role } });
        await audit(tx, ctx, user.id, "CREATE", { newValue: { name, email, role } });
        return viewOf(tx, ctx, user.id);
      });
      return { member, link: await signLink({ userId: member.userId, companyId: ctx.companyId, authVersion: 0 }) };
    } catch (e) {
      if ((e as { code?: string }).code === "P2002") throw new TeamRefusal(refuse.emailTaken()); // the unique email
      throw e;
    }
  });
}

export async function changeRole(ctx: Ctx, input: unknown): Promise<TeamResult<{ member: TeamMember }>> {
  const p = changeRoleInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { userId, fromRole, toRole } = p.data;
  return run(ctx, async (ctx) =>
    change(ctx, async (tx) => {
      const m = await target(tx, ctx, userId);
      if (m.role !== toRole) {
        if (m.role !== fromRole) throw new TeamRefusal(refuse.stale());
        await tx.membership.updateMany({ where: { companyId: ctx.companyId, userId }, data: { role: toRole } });
        if (!(await ownerIds(tx, ctx.companyId)).length) throw new TeamRefusal(refuse.lastOwner()); // rolls back
        await audit(tx, ctx, userId, "UPDATE", { oldValue: { role: m.role }, newValue: { role: toRole } });
      }
      return { member: await viewOf(tx, ctx, userId) };
    })
  );
}

export async function setAccess(ctx: Ctx, input: unknown): Promise<TeamResult<{ member: TeamMember }>> {
  const p = setAccessInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { userId, on } = p.data;
  return run(ctx, async (ctx) =>
    change(ctx, async (tx) => {
      const m = await target(tx, ctx, userId);
      if (!on && userId === ctx.userId) throw new TeamRefusal(refuse.ownAccount());
      if (m.user.isActive !== on) {
        // Turning off raises authVersion: signed out at the next click, and any unused link dies.
        await tx.user.update({ where: { id: userId }, data: { isActive: on, ...(on ? {} : { authVersion: { increment: 1 } }) } });
        if (!(await ownerIds(tx, ctx.companyId)).length) throw new TeamRefusal(refuse.lastOwner()); // rolls back
        await audit(tx, ctx, userId, on ? "ACTIVATE" : "ARCHIVE");
      }
      return { member: await viewOf(tx, ctx, userId) };
    })
  );
}

export async function newLink(ctx: Ctx, input: unknown): Promise<TeamResult<MemberWithLink>> {
  const p = newLinkInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { userId } = p.data;
  return run(ctx, async (ctx) => {
    countInvite(ctx.userId);
    const made = await change(ctx, async (tx) => {
      const m = await target(tx, ctx, userId);
      if (userId === ctx.userId) throw new TeamRefusal(refuse.ownAccount());
      if (!m.user.isActive) throw new TeamRefusal({ code: "NOT_ALLOWED", message: "Turn on their access first, then make a new link." });
      // Older links stop working and the person is signed out; the old password works until a new one is chosen.
      const { authVersion } = await tx.user.update({ where: { id: userId }, data: { authVersion: { increment: 1 } } });
      await audit(tx, ctx, userId, "LINK");
      return { member: await viewOf(tx, ctx, userId), authVersion };
    });
    return { member: made.member, link: await signLink({ userId, companyId: ctx.companyId, authVersion: made.authVersion }) };
  });
}

/** Only someone who never chose a password, so never signed in and made nothing. Frees the email. */
export async function removeMember(ctx: Ctx, input: unknown): Promise<TeamResult<{ done: true }>> {
  const p = removeMemberInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const { userId } = p.data;
  return run(ctx, async (ctx) =>
    change(ctx, async (tx) => {
      const m = await target(tx, ctx, userId);
      // The password check is part of the delete: a link used at the same moment wins. The membership goes with the user.
      const { count } = await tx.user.deleteMany({ where: { id: userId, passwordHash: NO_PASSWORD_HASH } });
      if (!count) throw new TeamRefusal({ code: "NOT_ALLOWED", message: "They have already joined. Turn off their access instead." });
      await audit(tx, ctx, userId, "DELETE", { oldValue: { name: m.user.name, email: m.user.email, role: m.role } });
      return { done: true as const };
    })
  );
}

// ---------- The link (public, no session) ----------

export async function setPassword(input: unknown): Promise<TeamResult<{ done: true }>> {
  const p = setPasswordInput.safeParse(input);
  if (!p.success) return { ok: false, error: invalidFrom(p.error.issues) };
  const invalid = { ok: false as const, error: refuse.linkInvalid() };
  const claims = await readLink(p.data.token);
  if (!claims) return invalid;
  const { userId, companyId, authVersion } = claims;
  // Looked up before hashing: a dead link costs no bcrypt work.
  const where = { id: userId, authVersion, isActive: true, memberships: { some: { companyId, company: { deletedAt: null } } } };
  if (!(await prisma.user.findFirst({ where, select: { id: true } }))) return invalid;
  const passwordHash = await bcrypt.hash(p.data.password, 12);
  return prisma.$transaction(async (tx) => {
    // One use: raising authVersion makes this same WHERE miss the second time.
    const { count } = await tx.user.updateMany({ where, data: { passwordHash, authVersion: { increment: 1 } } });
    if (!count) return invalid;
    await writeAudit(tx, { companyId, userId, entity: "Membership", entityId: userId, action: "JOIN" });
    return { ok: true as const, data: { done: true as const } };
  });
}
