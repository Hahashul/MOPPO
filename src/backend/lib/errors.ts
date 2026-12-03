import { Prisma } from "@prisma/client";

function isDatabaseError(e: unknown) {
  return (
    e instanceof Prisma.PrismaClientKnownRequestError ||
    e instanceof Prisma.PrismaClientValidationError ||
    e instanceof Prisma.PrismaClientUnknownRequestError ||
    e instanceof Prisma.PrismaClientInitializationError ||
    e instanceof Prisma.PrismaClientRustPanicError
  );
}

/**
 * One place that turns any thrown value into text that is safe to show.
 * Zod issues and our own service messages pass through as they are; database
 * errors are logged in full and replaced, so no query, column or constraint
 * detail ever reaches the screen. `duplicate` is shown for a unique clash (P2002).
 */
export function friendlyError(
  e: unknown,
  opts: { scope: string; duplicate?: string }
): string {
  if (e && typeof e === "object" && "issues" in e) {
    const issues = (e as { issues: { message: string }[] }).issues;
    return issues[0]?.message ?? "Invalid input.";
  }
  if (isDatabaseError(e)) {
    console.error(`${opts.scope} action failed:`, e);
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === "P2002" &&
      opts.duplicate
    ) {
      return opts.duplicate;
    }
    return "Something went wrong. Please try again.";
  }
  return e instanceof Error ? e.message : "Something went wrong. Please try again.";
}
