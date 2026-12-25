import type { Role } from "@prisma/client";
import { cache } from "react";
import { db } from "@/backend/database/db";
import type { Ctx } from "./ctx";
import { Refusal } from "./result";

// Who may do what. null: any member. A text: owner or
// admin only (owner only when also in OWNER_ONLY), and that text is the refusal. Checked in the service, not only in
// actions, so the Moppo agent acting for a person gets exactly that person's rights (Q8).
export const RULES = {
  "stock.read": null,
  "stock.adjust": null,
  "stock.opening": "Only an owner or admin can enter opening stock.",
  "stock.reverse": "Only an owner or admin can reverse stock lines.",
  "company.read": null,
  "company.update": "Only an owner or admin can change the company details.",
  "po.read": "Only an owner or admin can open purchases.",
  "po.save": "Only an owner or admin can open purchases.",
  "purchase.read": "Only an owner or admin can open purchases.",
  "purchase.save": "Only an owner or admin can open purchases.",
  "purchase.receive": "Only an owner or admin can open purchases.",
  "purchase.discard": "Only an owner or admin can open purchases.",
  "purchase.copy": "Only an owner or admin can open purchases.",
  "purchase.cancel": "Only an owner or admin can cancel a received bill.",
  "quotation.read": null,
  "quotation.save": null,
  "challan.read": null,
  "challan.save": null,
  "eway.save": null,
  "sale.read": null,
  "sale.save": null,
  "sale.issue": null,
  "sale.amend": null,
  "sale.discard": null,
  "sale.cancel": "Only an owner or admin can cancel an invoice.",
  "return.save": "Only an owner or admin can make or cancel a supplier return.",
  "note.read": null,
  "note.save": "Only an owner or admin can make a credit or debit note.",
  "note.cancel": "Only an owner or admin can cancel a credit or debit note.",
  "payment.read": null,
  "payment.record": null,
  "payment.allocate": null,
  "payment.unallocate": "Only an owner or admin can take a payment off an invoice or bill.",
  "payment.cancel": "Only an owner or admin can cancel a payment.",
  "payment.refund": "Only an owner or admin can record a refund.",
  "payment.setoff": "Only an owner or admin can set off what a contact owes against what we owe them.",
  "opening.read": null, // staff: only what customers owe (checked in the service)
  "opening.save": "Only an owner or admin can enter or change old balances.",
  "money.read": "Only an owner or admin can open Cash and bank.",
  "money.write": "Only an owner or admin can change Cash and bank.",
  "money.pick": null, // account names, to say where a payment went
  "report.basic": null,
  "report.full": "Not allowed for your role.",
  "production.read": null,
  "recipe.save": null,
  "recipe.deactivate": "Only an owner or admin can archive a recipe.",
  "order.save": null,
  "order.complete": null,
  "order.discard": null,
  "order.cancel": "Only an owner or admin can cancel a completed order.",
  "people.manage": "Only an owner can manage people.",
  "company.delete": "Only an owner can delete the company.",
} as const satisfies Record<string, string | null>;

export type Action = keyof typeof RULES;

// Never for an admin, and never for the Moppo agent, whoever it acts for.
export const OWNER_ONLY: ReadonlySet<Action> = new Set<Action>(["people.manage", "company.delete"]);

export const isManager = (role: Role) => role === "OWNER" || role === "ADMIN";

/** Cost prices, unit costs and everything about suppliers. A cost that may not be seen is sent as null. */
export const canSeeCosts = isManager;

// Within one page request (layout, page and several actions) the membership is read once;
// the role rule below still runs for every action. Outside a request nothing is remembered.
const membershipOf = cache((companyId: string, userId: string) =>
  db(companyId).membership.findFirst({ where: { userId, user: { isActive: true }, company: { deletedAt: null } }, select: { role: true } })
);

/** Roles the session query already read in this request (session.ts fills it), so it is not asked twice. */
export const sessionRoles = cache(() => new Map<string, Role>());

/** Reads the person's membership in ctx.companyId and refuses (FORBIDDEN) what their role can't do. */
export async function authorize(ctx: Ctx, action: Action): Promise<Role> {
  const known = sessionRoles().get(`${ctx.companyId}:${ctx.userId}`);
  const member = known ? { role: known } : await membershipOf(ctx.companyId, ctx.userId);
  if (!member) throw new Refusal({ code: "FORBIDDEN", message: "You are not a member of this company." });
  const denied = RULES[action];
  const allowed = OWNER_ONLY.has(action) ? member.role === "OWNER" && ctx.source !== "AGENT" : isManager(member.role);
  if (denied && !allowed) throw new Refusal({ code: "FORBIDDEN", message: denied });
  return member.role;
}
