import { Prisma, type Role } from "@prisma/client";
import { db } from "@/backend/database/db";
import { authorize, type Action } from "./authorize";
import { ctxSchema, type Ctx } from "./ctx";
import { Refusal, type ServiceError, type ServiceResult } from "./result";

type Db = ReturnType<typeof db>;

export const isPrismaCode = (e: unknown, ...codes: string[]) =>
  e instanceof Prisma.PrismaClientKnownRequestError && codes.includes(e.code);

// Postgres rolled the transaction back (deadlock 40P01, serialization failure 40001):
// raw queries report it as P2010 with the code in meta, model queries in the message.
const PG_ROLLED_BACK = /\b(40P01|40001)\b/;
const isRolledBack = (e: unknown) =>
  (isPrismaCode(e, "P2010") && PG_ROLLED_BACK.test(String((e as Prisma.PrismaClientKnownRequestError).meta?.code))) ||
  (e instanceof Prisma.PrismaClientUnknownRequestError && PG_ROLLED_BACK.test(e.message));

/**
 * Runs one service operation: checks ctx and the person's right to `action`,
 * turns a Refusal into an error result, runs once more after a unique-key race
 * (the second run finds what the other request made), and reports a dropped
 * connection, a timeout or a rolled-back transaction (deadlock, serialization
 * failure) as the module's own `retry` / `busy` error (both code RETRY).
 */
export async function runService<T, E extends ServiceError>(
  ctxIn: Ctx,
  action: Action,
  errors: { busy: E; retry: E },
  work: (ctx: Ctx, client: Db, role: Role) => Promise<T>
): Promise<ServiceResult<T, E>> {
  const ctx = ctxSchema.parse(ctxIn); // ctx comes from code, never a form: a bad one is a bug
  const client = db(ctx.companyId);
  for (let attempt = 0; ; attempt++) {
    try {
      const role = await authorize(client, ctx, action);
      return { ok: true, data: await work(ctx, client, role) };
    } catch (e) {
      if (e instanceof Refusal) return { ok: false, error: e.error as E };
      if (attempt === 0 && isPrismaCode(e, "P2002")) continue;
      // P2028: the transaction couldn't start or ran out of time; P2024: no free connection.
      if (isPrismaCode(e, "P2034", "P2028", "P2024") || isRolledBack(e)) return { ok: false, error: errors.busy };
      if (isPrismaCode(e, "P1017")) return { ok: false, error: errors.retry };
      throw e;
    }
  }
}
