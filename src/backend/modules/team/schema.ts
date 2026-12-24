import type { Role } from "@prisma/client";
import { z } from "zod";
import { Refusal, type ServiceResult } from "@/backend/lib/result";
import { profileSchema, signupSchema } from "@/backend/modules/auth/schema";

// The team module's contract (docs/T12_PLAN.md section 5): people, roles and sign-in links.

export { invalidFrom } from "@/backend/lib/result";

// ---------- Errors ----------

export const TEAM_ERROR_CODES = [
  "FORBIDDEN", "INVALID_INPUT", "EMAIL_TAKEN", "LAST_OWNER", "NOT_ALLOWED", "STALE", "NOT_FOUND", "TOO_MANY", "LINK_INVALID", "RETRY",
] as const;

export type TeamError = {
  code: (typeof TEAM_ERROR_CODES)[number];
  message: string;
  field?: string;
};
export type TeamResult<T> = ServiceResult<T, TeamError>;

export class TeamRefusal extends Refusal<TeamError> {}

export const refuse = {
  emailTaken: (): TeamError => ({
    code: "EMAIL_TAKEN",
    field: "email",
    message: "This email can't be added. If they are already on your team list, use New sign-in link. Otherwise use a different email.",
  }),
  lastOwner: (): TeamError => ({
    code: "LAST_OWNER",
    message: "Your company needs at least one owner who can sign in. Make someone else an owner first.",
  }),
  ownAccount: (): TeamError => ({ code: "NOT_ALLOWED", message: "You can't do this to your own account." }),
  stale: (): TeamError => ({
    code: "STALE",
    message: "This person's role was changed by someone else. Check it and try again.",
  }),
  notFound: (): TeamError => ({ code: "NOT_FOUND", message: "This person isn't on your team." }),
  tooMany: (): TeamError => ({ code: "TOO_MANY", message: "Too many tries. Wait an hour and try again." }),
  linkInvalid: (): TeamError => ({
    code: "LINK_INVALID",
    message: "This link has expired or was already used. Ask your company's owner for a new one.",
  }),
  retry: (): TeamError => ({
    code: "RETRY",
    message: "The connection dropped before the change was saved. Try again; nothing is saved twice.",
  }),
  busy: (): TeamError => ({
    code: "RETRY",
    message: "The system was busy, so this change wasn't saved. Try again; nothing is saved twice.",
  }),
};

// ---------- Results ----------

export type MemberStatus = "ACTIVE" | "INVITED" | "OFF"; // INVITED: no password set yet

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  role: Role;
  status: MemberStatus;
  isYou: boolean;
  addedAt: string; // ISO
  can: { changeRole: boolean; turnOff: boolean; turnOn: boolean; newLink: boolean; remove: boolean }; // remove: never joined
  lockedReason: string | null; // why changeRole and turnOff are off, for the tooltip
};

export type TeamChange = {
  id: string;
  at: string; // ISO
  byName: string | null;
  personName: string;
  kind: "ADDED" | "ROLE" | "OFF" | "ON" | "LINK" | "JOINED" | "REMOVED";
  from: Role | null;
  to: Role | null;
};

export type TeamList = { members: TeamMember[]; changes: TeamChange[] }; // members by name then id; the last 20 changes, newest first

export type SignInLink = { token: string; expiresAt: string }; // shown once, never stored

export type MemberWithLink = { member: TeamMember; link: SignInLink };

// ---------- Input ----------

const roleSchema = z.enum(["OWNER", "ADMIN", "STAFF"], { message: "Choose a role." });
const userId = z.string({ message: "Choose a person." }).min(1, "Choose a person.");

export const addMemberInput = z.object({
  name: profileSchema.shape.name,
  email: signupSchema.shape.email,
  role: roleSchema,
});
export type AddMemberInput = z.input<typeof addMemberInput>;

export const changeRoleInput = z.object({ userId, fromRole: roleSchema, toRole: roleSchema });
export type ChangeRoleInput = z.input<typeof changeRoleInput>;

export const setAccessInput = z.object({ userId, on: z.boolean() });
export type SetAccessInput = z.input<typeof setAccessInput>;

export const newLinkInput = z.object({ userId });
export type NewLinkInput = z.input<typeof newLinkInput>;

export const removeMemberInput = z.object({ userId });
export type RemoveMemberInput = z.input<typeof removeMemberInput>;

export const setPasswordInput = z
  .object({
    token: z.string(),
    password: signupSchema.shape.password,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, { message: "New passwords do not match", path: ["confirmPassword"] });
export type SetPasswordInput = z.input<typeof setPasswordInput>;
