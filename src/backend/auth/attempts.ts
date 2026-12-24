import { headers } from "next/headers";
import { prisma } from "../database/db";

// Limit on wrong passwords, kept in the database so every server instance shares it.
// A window opens at the first try and closes 15 minutes later however many more
// tries arrive, so nobody stays locked out longer than that.
const MINUTES = 15;

export const TOO_MANY = `Too many tries. Wait ${MINUTES} minutes and try again.`;

export type Limit = { key: string; max: number };

/** A limit on the caller's address, or none when the host does not say what it is. */
export async function ipLimit(scope: string, max: number): Promise<Limit[]> {
  // Vercel sets this header itself, so a visitor cannot choose it there.
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0].trim();
  return ip ? [{ key: `${scope}-ip:${ip}`, max }] : [];
}

/**
 * Counts a try against each limit before the password is checked, so parallel
 * guesses cannot all get through. False when one is used up; later limits are
 * then left alone. Call succeeded() when the password was right.
 */
export async function takeAttempt(limits: Limit[]): Promise<boolean> {
  for (const { key, max } of limits) {
    const [{ count }] = await prisma.$queryRaw<{ count: number }[]>`
      INSERT INTO "AuthAttempt" AS a ("key", "count", "since") VALUES (${key}, 1, now() AT TIME ZONE 'UTC')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN a."since" > (now() AT TIME ZONE 'UTC') - make_interval(mins => ${MINUTES}::int) THEN a."count" + 1 ELSE 1 END,
        "since" = CASE WHEN a."since" > (now() AT TIME ZONE 'UTC') - make_interval(mins => ${MINUTES}::int) THEN a."since" ELSE EXCLUDED."since" END
      RETURNING "count"`;
    if (count > max) return false;
  }
  return true;
}

/** The right password: the first limit (the account) starts again, the others get this try back. */
export async function succeeded([account, ...others]: Limit[]) {
  for (const { key } of others) {
    await prisma.authAttempt.updateMany({ where: { key }, data: { count: { decrement: 1 } } });
  }
  // Expired rows are dead weight; they go in the same delete.
  const expired = new Date(Date.now() - MINUTES * 60_000);
  await prisma.authAttempt.deleteMany({ where: { OR: [{ key: account.key }, { since: { lt: expired } }] } });
}
