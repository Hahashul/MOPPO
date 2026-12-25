import type { Role, User } from "@prisma/client";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { cache } from "react";
import { prisma } from "../database/db";
import { sessionRoles } from "../lib/authorize";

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
const readSession = cache(async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  // Only a bad or expired token means "signed out". A database error must throw,
  // or a connection blip shows "You are not signed in." and bounces to /login.
  let payload;
  try {
    ({ payload } = await jwtVerify(token, key));
  } catch {
    return null;
  }
  const { userId, companyId, authVersion } = payload as {
    userId: string;
    companyId: string;
    authVersion: number;
  };
  // One round trip: Prisma 5 sends `include` as two sequential queries. The
  // company's name rides along for the sidebar, so it costs no extra query.
  const [row] = await prisma.$queryRaw<(User & { role: Role; companyName: string; deletedAt: Date | null })[]>`
    SELECT u.*, m.role, c.name AS "companyName", c."deletedAt"
    FROM "Membership" m
    JOIN "User" u ON u.id = m."userId"
    JOIN "Company" c ON c.id = m."companyId"
    WHERE m."userId" = ${userId} AND m."companyId" = ${companyId}
  `;
  if (!row || !row.isActive || row.authVersion !== authVersion) return null;
  const { role, companyName, deletedAt, ...user } = row;
  if (!deletedAt) sessionRoles().set(`${companyId}:${userId}`, role);
  return { userId, companyId, companyName, role, user, deletedAt };
});

/** null when signed out, and for everyone in a deleted company. */
export async function getSession() {
  const s = await readSession();
  return s && !s.deletedAt ? s : null;
}

/** The one session a deleted company has: its owner's, for /restore. */
export async function getDeletedSession() {
  const s = await readSession();
  return s?.deletedAt && s.role === "OWNER" ? s : null;
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}