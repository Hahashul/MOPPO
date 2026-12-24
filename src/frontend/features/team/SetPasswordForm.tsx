"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore, useTransition } from "react";
import { setPasswordAction } from "@/backend/modules/team/actions";
import { refuse, type TeamError } from "@/backend/modules/team/schema";
import { Button } from "@/frontend/components/ui/button";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PasswordInput } from "@/frontend/components/moppo/password-input";

const noChange = () => () => {};
// The token sits after the #, so it never reaches a server log. null: not read yet (server render).
const readToken = () => window.location.hash.slice(1);

export function SetPasswordForm() {
  const router = useRouter();
  const token = useSyncExternalStore(noChange, readToken, () => null);
  const [error, setError] = useState<TeamError | null>(null);
  const [pending, startTransition] = useTransition();
  const sending = useRef(false);

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || !token) return;
    sending.current = true;
    const form = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      try {
        const res = await setPasswordAction({ token, password: String(form.get("password")), confirmPassword: String(form.get("confirmPassword")) });
        if (res.ok) return router.push("/login?saved=1");
        setError(res.error);
      } catch {
        setError({ code: "RETRY", message: "Couldn't save. Check your connection and try again." });
      }
      sending.current = false;
    });
  }

  if (token === "" || error?.code === "LINK_INVALID") {
    return (
      <div className="space-y-4">
        <p role="alert" className="text-sm">
          {refuse.linkInvalid().message}
        </p>
        <Link href="/login" className="text-sm text-primary underline-offset-4 hover:underline">
          Go to sign in
        </Link>
      </div>
    );
  }

  const fieldError = (field: string) => (error?.field === field ? error.message : undefined);
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <FormField label="New password" id="password" error={fieldError("password")}>
        <PasswordInput id="password" name="password" autoComplete="new-password" required className="h-9" />
      </FormField>
      <FormField label="Confirm password" id="confirmPassword" error={fieldError("confirmPassword")}>
        <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required className="h-9" />
      </FormField>
      {error && !error.field && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending || token === null}>
        {pending ? "Saving…" : "Save password"}
      </Button>
    </form>
  );
}
