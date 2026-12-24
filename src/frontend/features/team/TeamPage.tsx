"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { Role } from "@prisma/client";
import { addMemberAction, changeRoleAction, newLinkAction, removeMemberAction, setAccessAction } from "@/backend/modules/team/actions";
import type { SignInLink, TeamError, TeamList, TeamMember, TeamResult } from "@/backend/modules/team/schema";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/frontend/components/ui/dialog";
import { Input } from "@/frontend/components/ui/input";
import { ConfirmDialog } from "@/frontend/components/moppo/confirm-dialog";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordTable, type RecordColumn } from "@/frontend/components/moppo/record-table";
import { RowMenu } from "@/frontend/components/moppo/row-menu";
import { ago } from "@/frontend/features/activity/RecentActivity";
import { EntityDialog } from "@/frontend/features/settings/EntityDialog";
import { changeText, ROLE_LABELS, ROLES } from "./labels";
import { RoleSelect } from "./RoleSelect";

type Open =
  | { kind: "add" }
  | { kind: "role"; member: TeamMember }
  | { kind: "off"; member: TeamMember }
  | { kind: "remove"; member: TeamMember }
  | { kind: "link"; name: string; link: SignInLink }
  | null;

export function TeamPage({ team, now }: { team: TeamList; now: number }) {
  const router = useRouter();
  const [open, setOpen] = useState<Open>(null);
  const [error, setError] = useState<TeamError | null>(null);
  const [pending, startTransition] = useTransition();
  // Blocks a second click before the re-render disables the button.
  const sending = useRef(false);

  const [draft, setDraft] = useState<{ name: string; email: string; role: Role }>({ name: "", email: "", role: "STAFF" });

  function show(next: Open) {
    setError(null);
    setOpen(next);
  }

  function send<T>(action: () => Promise<TeamResult<T>>, done: (data: T) => void) {
    if (sending.current) return;
    sending.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await action();
        if (res.ok) {
          done(res.data);
          router.refresh();
        } else {
          setError(res.error);
          if (res.error.code === "STALE") router.refresh();
        }
      } catch {
        setError({ code: "RETRY", message: "Couldn't save. Check your connection and try again." });
      } finally {
        sending.current = false;
      }
    });
  }

  /** For menu entries with no dialog of their own to show a refusal in. */
  const toastRefusal = <T,>(action: () => Promise<TeamResult<T>>) => async () => {
    const res = await action();
    if (!res.ok) toast.error(res.error.message);
    return res;
  };

  const newLink = (m: TeamMember) =>
    send(toastRefusal(() => newLinkAction({ userId: m.userId })), (d) => show({ kind: "link", name: m.name, link: d.link }));
  const turnOn = (m: TeamMember) =>
    send(toastRefusal(() => setAccessAction({ userId: m.userId, on: true })), () => toast.success(`Access turned on for ${m.name}.`));

  const owners = team.members.filter((m) => m.role === "OWNER" && m.status === "ACTIVE").length;
  const dim = (m: TeamMember) => (m.status === "OFF" ? "opacity-60" : "");

  const columns: RecordColumn<TeamMember>[] = [
    { key: "name", header: "Name", primary: true, cell: (m) => <span className={dim(m)}>{m.isYou ? `${m.name} (you)` : m.name}</span> },
    { key: "email", header: "Email", cell: (m) => <span className={dim(m)}>{m.email}</span> },
    { key: "role", header: "Role", cell: (m) => <span className={dim(m)}>{ROLE_LABELS[m.role]}</span> },
    {
      key: "status",
      header: "Status",
      cell: (m) =>
        m.status === "ACTIVE" ? "Active" : <span className="text-muted-foreground">{m.status === "INVITED" ? "Invited" : "Access off"}</span>,
    },
  ];

  const addButton = (
    <Button
      onClick={() => {
        setDraft({ name: "", email: "", role: "STAFF" });
        show({ kind: "add" });
      }}
    >
      <Plus className="size-4" /> Add person
    </Button>
  );
  const fieldError = (field: string) => (error?.field === field ? error.message : undefined);
  const formError = error && !error.field ? error.message : null;

  return (
    <div className="space-y-6">
      <PageHeader title="Team & roles" action={addButton} />
      {owners === 1 && <p className="text-sm text-muted-foreground">Add a second owner, so you are never locked out.</p>}
      <RecordTable
        columns={columns}
        rows={team.members}
        getKey={(m) => m.userId}
        menu={(m) => (
          <RowMenu
            label={`Actions for ${m.name}`}
            items={[
              { label: "Change role", onSelect: () => show({ kind: "role", member: m }), disabledReason: m.can.changeRole ? null : m.lockedReason },
              ...(m.can.newLink ? [{ label: "New sign-in link", onSelect: () => newLink(m) }] : []),
              m.can.turnOn
                ? { label: "Turn on access", onSelect: () => turnOn(m) }
                : { label: "Turn off access", destructive: true, onSelect: () => show({ kind: "off", member: m }), disabledReason: m.can.turnOff ? null : m.lockedReason },
              ...(m.can.remove ? [{ label: "Remove", destructive: true, onSelect: () => show({ kind: "remove", member: m }) }] : []),
            ]}
          />
        )}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>What each role can do</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-3 text-sm">
              {ROLES.map((r) => (
                <div key={r.value} className="flex gap-3">
                  <dt className="w-16 shrink-0 font-medium">{r.label}</dt>
                  <dd className="text-muted-foreground">{r.can}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Recent changes</CardTitle>
          </CardHeader>
          <CardContent>
            {team.changes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No changes yet.</p>
            ) : (
              <ol className="space-y-3">
                {team.changes.map((c) => (
                  <li key={c.id} className="flex justify-between gap-3 text-sm">
                    <span>{changeText(c)}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{ago(new Date(c.at), now)}</span>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>

      <EntityDialog
        open={open?.kind === "add"}
        title="Add person"
        submitLabel="Add and get link"
        pending={pending}
        error={formError}
        onClose={() => !pending && show(null)}
        onSubmit={() => send(() => addMemberAction(draft), (d) => show({ kind: "link", name: d.member.name, link: d.link }))}
      >
        <FormField label="Name" id="member-name" required error={fieldError("name")}>
          <Input id="member-name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoComplete="off" className="h-9" />
        </FormField>
        <FormField label="Email" id="member-email" required error={fieldError("email")}>
          <Input id="member-email" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} autoComplete="off" className="h-9" />
        </FormField>
        <FormField label="Role" id="member-role" required error={fieldError("role")}>
          <RoleSelect id="member-role" value={draft.role} onChange={(role) => setDraft({ ...draft, role })} />
        </FormField>
      </EntityDialog>

      {open?.kind === "role" && (
        <RoleDialog
          member={open.member}
          pending={pending}
          error={error?.message ?? null}
          onClose={() => !pending && show(null)}
          onSave={(toRole) =>
            send(
              () => changeRoleAction({ userId: open.member.userId, fromRole: open.member.role, toRole }),
              (d) => {
                show(null);
                toast.success(`${d.member.name} is now ${ROLE_LABELS[d.member.role].toLowerCase()}.`);
              },
            )
          }
        />
      )}

      <ConfirmDialog
        open={open?.kind === "off"}
        onOpenChange={(o) => !o && !pending && show(null)}
        title={`Turn off access for ${open?.kind === "off" ? open.member.name : ""}?`}
        description="They are signed out at once. Their past work stays. You can turn it on again."
        confirmLabel="Turn off access"
        pendingLabel="Turning off…"
        pending={pending}
        error={error?.message}
        onConfirm={() => {
          if (open?.kind !== "off") return;
          const { userId, name } = open.member;
          send(
            () => setAccessAction({ userId, on: false }),
            () => {
              show(null);
              toast.success(`Access turned off for ${name}.`);
            },
          );
        }}
      />

      <ConfirmDialog
        open={open?.kind === "remove"}
        onOpenChange={(o) => !o && !pending && show(null)}
        title={`Remove ${open?.kind === "remove" ? open.member.name : ""}?`}
        description="They haven't joined yet. Their link stops working and you can add this email again."
        confirmLabel="Remove"
        pendingLabel="Removing…"
        pending={pending}
        error={error?.message}
        onConfirm={() => {
          if (open?.kind !== "remove") return;
          const { userId, name } = open.member;
          send(
            () => removeMemberAction({ userId }),
            () => {
              show(null);
              toast.success(`${name} was removed.`);
            },
          );
        }}
      />

      {open?.kind === "link" && <LinkDialog name={open.name} token={open.link.token} onClose={() => show(null)} />}
    </div>
  );
}

function RoleDialog({ member, pending, error, onClose, onSave }: { member: TeamMember; pending: boolean; error: string | null; onClose: () => void; onSave: (role: Role) => void }) {
  const [role, setRole] = useState<Role>(member.role);
  return (
    <EntityDialog open title={`Change role for ${member.name}`} submitLabel="Change role" pending={pending} error={error} onClose={onClose} onSubmit={() => onSave(role)}>
      <FormField label="Role" id="change-role">
        <RoleSelect id="change-role" value={role} onChange={setRole} />
      </FormField>
      {role === "OWNER" && member.role !== "OWNER" && <p className="text-sm text-warning">Owners can do everything, including removing you.</p>}
      {member.isYou && role !== "OWNER" && <p className="text-sm text-warning">You will lose access to this page.</p>}
    </EntityDialog>
  );
}

/** Mounted only after an add or a new link, so the browser's origin is there to build the address from. */
function LinkDialog({ name, token, onClose }: { name: string; token: string; onClose: () => void }) {
  const url = `${window.location.origin}/set-password#${token}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied.");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it.");
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sign-in link</DialogTitle>
          <DialogDescription>Send this to {name}. It works once, for 7 days. You won&apos;t see it again, but you can make a new one.</DialogDescription>
        </DialogHeader>
        <Input readOnly value={url} aria-label="Sign-in link" onFocus={(e) => e.target.select()} className="h-9 font-mono" />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={copy}>Copy link</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
