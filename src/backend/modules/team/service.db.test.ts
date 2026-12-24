import { SignJWT, jwtVerify } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readLink } from "@/backend/auth/link";
import { prisma } from "@/backend/database/db";
import type { Ctx } from "@/backend/lib/ctx";
import type { MemberWithLink } from "./schema";
import { addMember, changeRole, listTeam, newLink, removeMember, setAccess, setPassword } from "./service";

// Runs against the Neon test branch only (test/db-setup.ts). Each run makes its own QA companies.

const tag = `qa${Date.now()}`;
let n = 0;
type Role = "OWNER" | "ADMIN" | "STAFF";

async function person(companyId: string, role: Role, passwordHash = "x") {
  const user = await prisma.user.create({ data: { name: `QA person ${++n}`, email: `${tag}-${n}@moppo.test`, passwordHash } });
  await prisma.membership.create({ data: { userId: user.id, companyId, role } });
  return { companyId, userId: user.id, source: "USER" } satisfies Ctx;
}
async function company() {
  const { id } = await prisma.company.create({ data: { name: `QA team ${tag} ${++n}` } });
  return { id, owner: await person(id, "OWNER") };
}

let A: Awaited<ReturnType<typeof company>>;
let B: Awaited<ReturnType<typeof company>>;
beforeAll(async () => {
  [A, B] = [await company(), await company()];
});
afterEach(() => {
  vi.useRealTimers();
});

const ok = <T>(r: { ok: true; data: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.data;
};
const code = (r: { ok: boolean; error?: { code: string } }) => (r.ok ? "OK" : r.error?.code);
const add = async (owner: Ctx, role: Role): Promise<MemberWithLink> =>
  ok(await addMember(owner, { name: `QA added ${++n}`, email: `${tag}-add-${n}@moppo.test`, role }));
const use = (token: string, password = "qa-password-1") => setPassword({ token, password, confirmPassword: password });
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } });
const audits = (companyId: string) => prisma.auditLog.findMany({ where: { companyId, entity: "Membership" }, orderBy: { createdAt: "asc" } });
const workingOwners = async (companyId: string) =>
  prisma.membership.count({ where: { companyId, role: "OWNER", user: { isActive: true } } });

describe("adding and links", () => {
  it("adds an invited person whose link works once, with one audit row per change and no secret in it", async () => {
    const c = await company();
    const { member, link } = await add(c.owner, "STAFF");
    expect(member).toMatchObject({ role: "STAFF", status: "INVITED", isYou: false, can: { changeRole: true, turnOff: true, turnOn: false, newLink: true }, lockedReason: null });

    // two submits at once set one password
    const twice = await Promise.all([use(link.token), use(link.token, "qa-password-2")]);
    expect(twice.map(code).sort()).toEqual(["LINK_INVALID", "OK"]);
    expect(code(await use(link.token))).toBe("LINK_INVALID");

    ok(await changeRole(c.owner, { userId: member.userId, fromRole: "STAFF", toRole: "ADMIN" }));
    ok(await changeRole(c.owner, { userId: member.userId, fromRole: "STAFF", toRole: "ADMIN" })); // no change, no row
    expect(code(await changeRole(c.owner, { userId: member.userId, fromRole: "STAFF", toRole: "OWNER" }))).toBe("STALE");
    ok(await setAccess(c.owner, { userId: member.userId, on: false }));
    ok(await setAccess(c.owner, { userId: member.userId, on: false }));
    expect(code(await newLink(c.owner, { userId: member.userId }))).toBe("NOT_ALLOWED");
    ok(await setAccess(c.owner, { userId: member.userId, on: true }));

    const rows = await audits(c.id);
    expect(rows.map((r) => r.action)).toEqual(["CREATE", "JOIN", "UPDATE", "ARCHIVE", "ACTIVATE"]);
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(link.token);
    expect(stored).not.toContain("qa-password");
    expect(stored).not.toContain("$2");
    const team = ok(await listTeam(c.owner));
    expect(team.changes.map((x) => x.kind)).toEqual(["ON", "OFF", "ROLE", "JOINED", "ADDED"]);
    expect(team.members.find((m) => m.userId === member.userId)).toMatchObject({ status: "ACTIVE", role: "ADMIN" });
  });

  it("refuses a link that expired, was replaced, or whose person changed password or was turned off; a session is not a link", async () => {
    const c = await company();
    const old = await add(c.owner, "STAFF");
    const fresh = ok(await newLink(c.owner, { userId: old.member.userId }));
    expect(code(await use(old.link.token))).toBe("LINK_INVALID");

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(Date.parse(fresh.link.expiresAt) + 1000));
    expect(await readLink(fresh.link.token)).toBeNull();
    vi.useRealTimers();

    await prisma.user.update({ where: { id: old.member.userId }, data: { authVersion: { increment: 1 } } }); // as a password change does
    expect(code(await use(fresh.link.token))).toBe("LINK_INVALID");

    const off = await add(c.owner, "STAFF");
    ok(await setAccess(c.owner, { userId: off.member.userId, on: false }));
    expect(code(await use(off.link.token))).toBe("LINK_INVALID");

    const sessionKey = new TextEncoder().encode(process.env.AUTH_SECRET);
    const session = await new SignJWT({ userId: c.owner.userId, companyId: c.id, authVersion: 0 })
      .setProtectedHeader({ alg: "HS256" }).setExpirationTime("7d").sign(sessionKey);
    expect(await readLink(session)).toBeNull();
    await expect(jwtVerify(old.link.token, sessionKey)).rejects.toThrow();
  });

  it("refuses a taken email from this or another company, and the 21st add in an hour", async () => {
    const c = await company();
    const taken = (await user(B.owner.userId)).email;
    expect(code(await addMember(c.owner, { name: "QA taken", email: taken, role: "STAFF" }))).toBe("EMAIL_TAKEN");
    const first = await add(c.owner, "STAFF");
    expect(code(await addMember(c.owner, { name: "QA taken", email: first.member.email.toUpperCase(), role: "STAFF" }))).toBe("EMAIL_TAKEN");
    // two tries and one add so far count as 3
    for (let i = 3; i < 20; i++) expect(code(await addMember(c.owner, { name: "QA taken", email: taken, role: "STAFF" }))).toBe("EMAIL_TAKEN");
    expect(code(await addMember(c.owner, { name: "QA late", email: `${tag}-late@moppo.test`, role: "STAFF" }))).toBe("TOO_MANY");
    expect(code(await newLink(c.owner, { userId: first.member.userId }))).toBe("TOO_MANY");
  });
});

describe("removing", () => {
  it("lets an owner remove only a person who never joined, which frees the email", async () => {
    const invited = await add(A.owner, "STAFF");
    const { userId, email, name } = invited.member;
    expect(code(await removeMember(B.owner, { userId }))).toBe("NOT_FOUND"); // another company
    const admin = await person(A.owner.companyId, "ADMIN");
    expect(code(await removeMember(admin, { userId }))).toBe("FORBIDDEN");
    expect(code(await removeMember(A.owner, { userId: admin.userId }))).toBe("NOT_ALLOWED"); // has a password
    expect(await removeMember(A.owner, { userId })).toEqual({ ok: true, data: { done: true } });
    expect(await prisma.user.findUnique({ where: { id: userId } })).toBeNull();
    expect(code(await use(invited.link.token))).toBe("LINK_INVALID");
    expect(ok(await listTeam(A.owner)).changes[0]).toMatchObject({ kind: "REMOVED", personName: name });
    expect(code(await addMember(A.owner, { name, email, role: "STAFF" }))).toBe("OK"); // free again
  });
});

describe("the last owner", () => {
  it("cannot step down; invited and turned-off owners don't count", async () => {
    const c = await company();
    const down = () => changeRole(c.owner, { userId: c.owner.userId, fromRole: "OWNER", toRole: "ADMIN" });
    expect(ok(await listTeam(c.owner)).members[0]).toMatchObject({ can: { changeRole: false, turnOff: false }, lockedReason: expect.stringContaining("at least one owner") });
    expect(code(await down())).toBe("LAST_OWNER");
    expect(code(await setAccess(c.owner, { userId: c.owner.userId, on: false }))).toBe("NOT_ALLOWED");
    await add(c.owner, "OWNER"); // invited: has no password yet
    expect(code(await down())).toBe("LAST_OWNER");
    const second = await person(c.id, "OWNER");
    ok(await setAccess(c.owner, { userId: second.userId, on: false }));
    expect(code(await down())).toBe("LAST_OWNER");
    ok(await setAccess(c.owner, { userId: second.userId, on: true }));
    expect(code(await down())).toBe("OK");
    expect(code(await listTeam(c.owner))).toBe("FORBIDDEN"); // the new role works at once
  });

  it("two owners demoting each other at once leaves one; the one demoted while waiting is refused", async () => {
    const c = await company();
    const other = await person(c.id, "OWNER");
    const demote = (by: Ctx, userId: string) => changeRole(by, { userId, fromRole: "OWNER", toRole: "ADMIN" });
    const both = await Promise.all([demote(c.owner, other.userId), demote(other, c.owner.userId)]);
    expect(both.map(code).sort()).toEqual(["FORBIDDEN", "OK"]);
    expect(await workingOwners(c.id)).toBe(1);
  });
});

describe("other companies", () => {
  it("cannot list, change, turn off or link this company's people, nor a person with two memberships", async () => {
    const mine = await person(A.id, "STAFF");
    const list = ok(await listTeam(B.owner));
    expect(list.members.map((m) => m.userId)).not.toContain(mine.userId);
    const tries = async (by: Ctx, userId: string) => [
      code(await changeRole(by, { userId, fromRole: "STAFF", toRole: "ADMIN" })),
      code(await setAccess(by, { userId, on: false })),
      code(await newLink(by, { userId })),
    ];
    expect(await tries(B.owner, mine.userId)).toEqual(["NOT_FOUND", "NOT_FOUND", "NOT_FOUND"]);
    await prisma.membership.create({ data: { userId: mine.userId, companyId: B.id, role: "STAFF" } });
    expect(await tries(A.owner, mine.userId)).toEqual(["NOT_FOUND", "NOT_FOUND", "NOT_FOUND"]);
    expect(await user(mine.userId)).toMatchObject({ isActive: true, authVersion: 0 });
    expect(code(await listTeam(await person(A.id, "ADMIN")))).toBe("FORBIDDEN");
  });
});
