"use server";

import { callService } from "@/backend/lib/action";
import { friendlyError } from "@/backend/lib/errors";
import type { AddMemberInput, ChangeRoleInput, NewLinkInput, RemoveMemberInput, SetAccessInput, SetPasswordInput, TeamResult } from "./schema";
import { addMember, changeRole, listTeam, newLink, removeMember, setAccess, setPassword } from "./service";

const REFRESH = [["/settings/team", "page"]] as const;

export async function listTeamAction() {
  return callService("team", (ctx) => listTeam(ctx));
}

export async function addMemberAction(input: AddMemberInput) {
  return callService("team", (ctx) => addMember(ctx, input), REFRESH);
}

export async function changeRoleAction(input: ChangeRoleInput) {
  // Changing your own role changes the sidebar, so refresh the whole app shell.
  return callService("team", (ctx) => changeRole(ctx, input), [["/", "layout"]]);
}

export async function setAccessAction(input: SetAccessInput) {
  return callService("team", (ctx) => setAccess(ctx, input), REFRESH);
}

export async function newLinkAction(input: NewLinkInput) {
  return callService("team", (ctx) => newLink(ctx, input), REFRESH);
}

export async function removeMemberAction(input: RemoveMemberInput) {
  return callService("team", (ctx) => removeMember(ctx, input), REFRESH);
}

/** Public: the token in the link is the only proof. */
export async function setPasswordAction(input: SetPasswordInput): Promise<TeamResult<{ done: true }>> {
  try {
    return await setPassword(input);
  } catch (e) {
    return { ok: false, error: { code: "RETRY", message: friendlyError(e, { scope: "set-password" }) } };
  }
}
