import { z } from "zod";

// Who is acting, for every service. It comes from code (a verified session, or
// the Moppo agent's caller), never from a form.

const idText = z.string().trim().min(1).max(40);

/**
 * userId is always the person. An agent acts for a named user with that user's
 * permissions, never on its own (owner, Q8), so AGENT needs both.
 */
export const ctxSchema = z.discriminatedUnion("source", [
  z.object({ companyId: idText, userId: idText, source: z.literal("USER") }),
  z.object({ companyId: idText, userId: idText, source: z.literal("AGENT"), agentId: idText }),
]);
export type Ctx = z.infer<typeof ctxSchema>;
