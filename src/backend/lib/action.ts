import { revalidatePath } from "next/cache";
import { requireSession } from "@/backend/auth/permissions";
import type { Ctx } from "./ctx";
import { friendlyError } from "./errors";
import type { ServiceError, ServiceResult } from "./result";

// What every module's actions.ts does around its service call.

/** ctx comes from the session only: a form can never set source or agentId. */
export async function sessionCtx(): Promise<Ctx> {
  const s = await requireSession(); // signed out: throws, like every other module
  return { companyId: s.companyId, userId: s.userId, source: "USER" };
}

type Refresh = readonly (readonly [path: string, type: "layout" | "page"])[];

/**
 * Runs a service for the signed-in person. A real write passes `refresh`: those
 * paths are revalidated after a successful save (leave it out for reads and
 * dry runs). An unexpected throw becomes RETRY with friendlyError's text, so
 * database detail never reaches the screen.
 */
export async function callService<T, E extends ServiceError>(
  scope: string,
  work: (ctx: Ctx) => Promise<ServiceResult<T, E>>,
  refresh?: Refresh
): Promise<ServiceResult<T, E>> {
  const ctx = await sessionCtx();
  try {
    const res = await work(ctx);
    if (refresh && res.ok) for (const [path, type] of refresh) revalidatePath(path, type);
    return res;
  } catch (e) {
    return { ok: false, error: { code: "RETRY", message: friendlyError(e, { scope }) } as E };
  }
}
