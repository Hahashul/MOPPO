import type { Role } from "@prisma/client";
import type { TeamChange } from "@/backend/modules/team/schema";

export const ROLES: { value: Role; label: string; can: string }[] = [
  { value: "OWNER", label: "Owner", can: "Everything, including people and roles." },
  { value: "ADMIN", label: "Admin", can: "Everything except people and roles." },
  { value: "STAFF", label: "Staff", can: "Contacts, items, stock, production, sales and customer payments. No costs, purchases or settings." },
];

export const ROLE_LABELS: Record<Role, string> = { OWNER: "Owner", ADMIN: "Admin", STAFF: "Staff" };

const AS: Record<Role, string> = { OWNER: "an owner", ADMIN: "an admin", STAFF: "staff" };

export function changeText({ kind, byName, personName, to }: TeamChange) {
  const by = byName ?? "Someone";
  if (kind === "ADDED") return `${by} added ${personName}${to ? ` as ${ROLE_LABELS[to].toLowerCase()}` : ""}`;
  if (kind === "ROLE") return `${by} made ${personName} ${to ? AS[to] : "a new role"}`;
  if (kind === "OFF") return `${by} turned off access for ${personName}`;
  if (kind === "ON") return `${by} turned access back on for ${personName}`;
  if (kind === "LINK") return `${by} made a new sign-in link for ${personName}`;
  if (kind === "REMOVED") return `${by} removed ${personName}`;
  return `${personName} set a password`;
}
