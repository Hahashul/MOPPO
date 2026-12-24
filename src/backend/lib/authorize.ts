import type { Role } from "@prisma/client";
import { cache } from "react";
import { db } from "@/backend/database/db";
import type { Ctx } from "./ctx";
import { Refusal } from "./result";

// Who may do what, until T12's roles matrix. null: any member. A text: owner or
// admin only, and that text is the refusal. Checked in the service, not only in
// actions, so the Moppo agent acting for a person gets exactly that person's rights (Q8).
const RULES = {
  "stock.read": null,
  "stock.adjust": null,
  "stock.opening": "Only an owner or admin can enter opening stock.",
  "stock.reverse": "Only an owner or admin can reverse stock lines.",
  "company.read": null,
  "company.update": "Only an owner or admin can change the company details.",
  "purchase.read": null,
  "purchase.save": null,
  "purchase.receive": null,
  "purchase.discard": null,
  "purchase.copy": null,
  "purchase.cancel": "Only an owner or admin can cancel a received bill.",
  "sale.read": null,
  "sale.save": null,
  "sale.issue": null,
  "sale.amend": null,
  "sale.discard": null,
  "sale.cancel": "Only an owner or admin can cancel an invoice.",
  "payment.read": null,
  "payment.record": null,
  "payment.allocate": null,
  "payment.unallocate": "Only an owner or admin can take a payment off an invoice or bill.",
  "payment.cancel": "Only an owner or admin can cancel a payment.",
  "report.basic": null,
  "report.full": "Not allowed for your role.",
  "production.read": null,
  "recipe.save": null,
  "recipe.deactivate": "Only an owner or admin can archive a recipe.",
  "order.save": null,
  "order.complete": null,
  "order.discard": null,
  "order.cancel": "Only an owner or admin can cancel a completed order.",
} as const satisfies Record<string, string | null>;

export type Action = keyof typeof RULES;

export const isManager = (role: Role) => role === "OWNER" || role === "ADMIN";

// Within one page request (layout, page and several actions) the membership is read once;
// the role rule below still runs for every action. Outside a request nothing is remembered.
const membershipOf = cache((companyId: string, userId: string) =>
  db(companyId).membership.findFirst({ where: { userId, user: { isActive: true } }, select: { role: true } })
);

/** Reads the person's membership in ctx.companyId and refuses (FORBIDDEN) what their role can't do. */
export async function authorize(ctx: Ctx, action: Action): Promise<Role> {
  const member = await membershipOf(ctx.companyId, ctx.userId);
  if (!member) throw new Refusal({ code: "FORBIDDEN", message: "You are not a member of this company." });
  const denied = RULES[action];
  if (denied && !isManager(member.role)) throw new Refusal({ code: "FORBIDDEN", message: denied });
  return member.role;
}
