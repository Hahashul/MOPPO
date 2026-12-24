import { createHash } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";

// Sign-in links (docs/T12_PLAN.md 6.1): a signed token, 7 days, single use through authVersion.

/**
 * The hash of no password. A person who has not chosen one yet has it, and login compares
 * with it for an unknown email, so both take as long as a wrong password (same cost, 12).
 */
export const NO_PASSWORD_HASH = "$2a$12$C6UzMDM.H6dfI/f/IKcEeO5H1S2bY7iHqJ0nQ1mK0m0k0m0k0m0k0";

const WEEK = 60 * 60 * 24 * 7;

// Not the session cookie's key, so neither token can be used as the other.
function key() {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is missing.");
  return createHash("sha256").update(`${secret}:set-password`).digest();
}

export type LinkClaims = { userId: string; companyId: string; authVersion: number };

export async function signLink(claims: LinkClaims) {
  const exp = Math.floor(Date.now() / 1000) + WEEK;
  const token = await new SignJWT({ ...claims }).setProtectedHeader({ alg: "HS256" }).setExpirationTime(exp).sign(key());
  return { token, expiresAt: new Date(exp * 1000).toISOString() };
}

/** null for anything that is not an unexpired link: changed, expired, or a session cookie. */
export async function readLink(token: string): Promise<LinkClaims | null> {
  const k = key();
  try {
    const { payload } = await jwtVerify(token, k, { algorithms: ["HS256"] });
    const { userId, companyId, authVersion } = payload;
    return typeof userId === "string" && typeof companyId === "string" && typeof authVersion === "number"
      ? { userId, companyId, authVersion }
      : null;
  } catch {
    return null;
  }
}
