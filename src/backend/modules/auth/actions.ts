"use server";

import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { ipLimit, succeeded, takeAttempt, TOO_MANY } from "@/backend/auth/attempts";
import { NO_PASSWORD_HASH } from "@/backend/auth/link";
import { requireSession } from "@/backend/auth/permissions";
import { writeAudit } from "@/backend/database/audit";
import { prisma } from "@/backend/database/db";
import { createSession, destroySession } from "@/backend/auth/session";
import { friendlyError } from "@/backend/lib/errors";
import { seedItemSetup } from "@/backend/modules/item-setup/defaults";
import { seedMoneyAccounts } from "@/backend/modules/money/accounts";
import { loginSchema, passwordSchema, profileSchema, signupSchema } from "./schema";

export type FormState = { error?: string; success?: string } | undefined;

// One message for every failed sign-in, and one neutral message for every signup
// failure that is not a field error, so neither says whether an email is
// registered. Fully identical responses for new and existing emails need an
// email-verification flow.
const GENERIC_AUTH_ERROR = "Wrong email or password.";
const SIGNUP_ERROR =
  "We couldn't create an account with these details. If you already have an account, sign in.";

export async function signupAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { name, email, password, companyName } = parsed.data;
  // Signups per address, taken email or not: it stops one caller probing which emails exist.
  if (!(await takeAttempt(await ipLimit("signup", 10)))) return { error: TOO_MANY };
  const passwordHash = await bcrypt.hash(password, 12);

  let created;
  try {
    // No email lookup first: the user row goes in after the company setup, so a
    // taken email fails only after the same work as a real signup, and the
    // response time does not reveal whether the email is registered.
    created = await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({ data: { name: companyName } });
      await tx.warehouse.create({
        data: { companyId: company.id, name: "Main Store", isDefault: true },
      });
      // Starting item types and units, so Settings is usable on day one.
      await seedItemSetup(tx, company.id);
      await seedMoneyAccounts(tx, company.id);
      const user = await tx.user.create({ data: { name, email, passwordHash } });
      await tx.membership.create({
        data: { userId: user.id, companyId: company.id, role: "OWNER" },
      });
      return { user, company };
    });
  } catch (e) {
    // A taken email fails on the unique index (P2002), rolls everything back and
    // gets the neutral message. Anything else is logged here and shown the same.
    if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) {
      console.error("signup failed:", e);
    }
    return { error: SIGNUP_ERROR };
  }
  const { user, company } = created;

  await createSession(user.id, company.id, user.authVersion);
  redirect("/dashboard");
}

export async function loginAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { email, password } = parsed.data;
  // Counted the same for unknown emails, so the limit says nothing about who exists.
  const limits = [{ key: `login:${email.slice(0, 254)}`, max: 10 }, ...(await ipLimit("login", 30))];
  if (!(await takeAttempt(limits))) return { error: TOO_MANY };

  const user = await prisma.user.findUnique({
    where: { email },
    include: { memberships: { orderBy: { id: "asc" }, take: 1, include: { company: { select: { deletedAt: true } } } } },
  });

  const ok = await bcrypt.compare(password, user?.passwordHash ?? NO_PASSWORD_HASH);
  if (!user || !ok || user.memberships.length === 0) {
    return { error: GENERIC_AUTH_ERROR };
  }
  // Said only after the right password, so it tells a stranger nothing.
  if (!user.isActive) return { error: "Your access is turned off. Ask the owner of your company." };

  await succeeded(limits);

  // Said only after the right password, so it tells a stranger nothing.
  const [member] = user.memberships;
  const deleted = !!member.company.deletedAt;
  if (deleted && member.role !== "OWNER") return { error: "This company was deleted. Ask its owner if this is a mistake." };

  await createSession(user.id, member.companyId, user.authVersion);
  redirect(deleted ? "/restore" : "/dashboard");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}

// The signed-in user edits their own name; the user id comes from the session only.
export async function updateProfileAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  try {
    const s = await requireSession();
    const parsed = profileSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { name } = parsed.data;

    if (name !== s.user.name) {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({ where: { id: s.userId }, data: { name } });
        await writeAudit(tx, {
          companyId: s.companyId, userId: s.userId, entity: "User", entityId: s.userId,
          action: "UPDATE", oldValue: { name: s.user.name }, newValue: { name },
        });
      });
      revalidatePath("/", "layout"); // the name shows in the app shell
    }
    return { success: "Profile saved." };
  } catch (e) {
    return { error: friendlyError(e, { scope: "profile" }) };
  }
}

/**
 * Changes the signed-in user's password. Bumping authVersion signs out every
 * other session; this one gets a fresh cookie and keeps working.
 */
export async function changePasswordAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  try {
    const s = await requireSession();
    const parsed = passwordSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { currentPassword, newPassword } = parsed.data;

    const limits = [{ key: `password:${s.userId}`, max: 10 }];
    if (!(await takeAttempt(limits))) return { error: TOO_MANY };
    if (!(await bcrypt.compare(currentPassword, s.user.passwordHash))) {
      return { error: "Current password is incorrect." };
    }
    await succeeded(limits);
    const passwordHash = await bcrypt.hash(newPassword, 12);
    const user = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: s.userId },
        data: { passwordHash, authVersion: { increment: 1 } },
      });
      // Never the password or its hash.
      await writeAudit(tx, {
        companyId: s.companyId, userId: s.userId, entity: "User", entityId: s.userId,
        action: "UPDATE", newValue: { password: "changed" },
      });
      return u;
    });
    await createSession(s.userId, s.companyId, user.authVersion);
    return { success: "Password changed." };
  } catch (e) {
    return { error: friendlyError(e, { scope: "profile" }) };
  }
}
