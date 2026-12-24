import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/backend/database/db";
import { loginAction, signupAction } from "@/backend/modules/auth/actions";
import { takeAttempt, TOO_MANY } from "./attempts";

// Runs against the Neon test branch only (test/db-setup.ts).

const ip = vi.hoisted(() => ({ value: "" }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(ip.value ? { "x-forwarded-for": ip.value } : {}),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));

const form = (values: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
};
const signIn = (email: string, password: string) =>
  loginAction(undefined, form({ email, password })).then((s) => s?.error, (e: Error) => e.message);

describe("wrong-password limit", () => {
  it("stops at the limit, even for parallel tries, and opens again after 15 minutes", async () => {
    const limits = [{ key: `qa:${randomUUID()}`, max: 3 }];
    const tries = await Promise.all(Array.from({ length: 6 }, () => takeAttempt(limits)));
    expect(tries.filter(Boolean)).toHaveLength(3);
    await prisma.authAttempt.update({ where: { key: limits[0].key }, data: { since: new Date(Date.now() - 16 * 60_000) } });
    expect(await takeAttempt(limits)).toBe(true);
  });

  it("refuses even the right password after 10 wrong ones, and a success starts the count again", async () => {
    const email = `qa-${randomUUID()}@moppo.test`;
    const company = await prisma.company.create({ data: { name: "QA limit" } });
    const user = await prisma.user.create({ data: { name: "QA limit", email, passwordHash: await bcrypt.hash("qa-pass-1234", 4) } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role: "OWNER" } });
    ip.value = "";

    for (let i = 0; i < 9; i++) expect(await signIn(email, "wrong")).toBe("Wrong email or password.");
    expect(await signIn(email, "qa-pass-1234")).toBe("redirect /dashboard");
    for (let i = 0; i < 10; i++) expect(await signIn(email, "wrong")).toBe("Wrong email or password.");
    expect(await signIn(email, "qa-pass-1234")).toBe(TOO_MANY);
  });

  it("says access is off only when the password was right", async () => {
    const email = `qa-${randomUUID()}@moppo.test`;
    const company = await prisma.company.create({ data: { name: "QA off" } });
    const user = await prisma.user.create({ data: { name: "QA off", email, isActive: false, passwordHash: await bcrypt.hash("qa-pass-1234", 4) } });
    await prisma.membership.create({ data: { userId: user.id, companyId: company.id, role: "STAFF" } });
    ip.value = "";

    expect(await signIn(email, "wrong")).toBe("Wrong email or password.");
    expect(await signIn(email, "qa-pass-1234")).toBe("Your access is turned off. Ask the owner of your company.");
  });

  it("limits signups from one address", async () => {
    const email = `qa-${randomUUID()}@moppo.test`;
    await prisma.user.create({ data: { name: "QA taken", email, passwordHash: "x" } });
    ip.value = `qa-${randomUUID()}`;
    const signUp = () =>
      signupAction(undefined, form({ name: "QA", email, password: "qa-pass-1234", companyName: "QA taken" })).then((s) => s?.error);

    for (let i = 0; i < 10; i++) expect(await signUp()).toMatch(/couldn't create/);
    expect(await signUp()).toBe(TOO_MANY);
  });
});
