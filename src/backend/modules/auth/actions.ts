"use server";

import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { prisma } from "@/backend/database/db";
import { createSession, destroySession } from "@/backend/auth/session";
import { seedItemSetup } from "@/backend/modules/item-setup/defaults";
import { loginSchema, signupSchema } from "./schema";

export type FormState = { error?: string } | undefined;

// One message for every failed sign-in, and one neutral message for every signup
// failure that is not a field error, so neither says whether an email is
// registered. Fully identical responses for new and existing emails need an
// email-verification flow.
const GENERIC_AUTH_ERROR = "Wrong email or password.";
const SIGNUP_ERROR =
  "We couldn't create an account with these details. If you already have an account, sign in.";

// Used so a wrong email takes as long as a wrong password (prevents email guessing).
// A fixed hash is safe here: its cost factor (12) is identical to bcrypt.hash(password, 12),
// so the comparison takes the same time as a real account.
const DUMMY_HASH =
  "$2a$12$C6UzMDM.H6dfI/f/IKcEeO5H1S2bY7iHqJ0nQ1mK0m0k0m0k0m0k0";

export async function signupAction(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const { name, email, password, companyName } = parsed.data;

  // The password hash is computed on both paths (existing email or not), so the
  // response time does not reveal whether the email is already registered.
  // It runs alongside the lookup, so a real signup is not slowed down.
  const [exists, passwordHash] = await Promise.all([
    prisma.user.findUnique({ where: { email } }),
    bcrypt.hash(password, 12),
  ]);
  if (exists) return { error: SIGNUP_ERROR };

  let created;
  try {
    created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { name, email, passwordHash } });
      const company = await tx.company.create({ data: { name: companyName } });
      await tx.membership.create({
        data: { userId: user.id, companyId: company.id, role: "OWNER" },
      });
      await tx.warehouse.create({
        data: { companyId: company.id, name: "Main Store", isDefault: true },
      });
      // Starting item types and units, so Settings is usable on day one.
      await seedItemSetup(tx, company.id);
      return { user, company };
    });
  } catch (e) {
    // Two signups with the same email at once: the unique index catches the
    // loser (P2002), which gets the same message. Anything else is logged here
    // and shown as the same neutral message.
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

  const user = await prisma.user.findUnique({
    where: { email },
    include: { memberships: { orderBy: { id: "asc" }, take: 1 } },
  });

  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok || !user.isActive || user.memberships.length === 0) {
    return { error: GENERIC_AUTH_ERROR };
  }

  await createSession(user.id, user.memberships[0].companyId, user.authVersion);
  redirect("/dashboard");
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}