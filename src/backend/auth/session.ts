import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "../database/db";

const secret = process.env.AUTH_SECRET;
if (!secret || secret.length < 32) {
  throw new Error(
    "AUTH_SECRET is missing or shorter than 32 characters. Set it in .env (for example: openssl rand -base64 32)."
  );
}

const key = new TextEncoder().encode(secret);
const COOKIE = "moppo_session";
const WEEK = 60 * 60 * 24 * 7;

export async function createSession(
  userId: string,
  companyId: string,
  authVersion: number
) {
  const token = await new SignJWT({ userId, companyId, authVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(key);

  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: WEEK,
  });
}

// cache() makes this run once per request, even if layout, page and actions all call it.
export const getSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key);
    const { userId, companyId, authVersion } = payload as {
      userId: string;
      companyId: string;
      authVersion: number;
    };
    const m = await prisma.membership.findUnique({
      where: { userId_companyId: { userId, companyId } },
      include: { user: true },
    });
    if (!m || !m.user.isActive || m.user.authVersion !== authVersion) return null;
    return { userId, companyId, role: m.role, user: m.user };
  } catch {
    return null;
  }
});

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}