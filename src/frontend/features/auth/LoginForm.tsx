"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { AlertCircle, Loader2Icon } from "lucide-react";
import { loginAction } from "@/backend/modules/auth/actions";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PasswordInput } from "@/frontend/components/moppo/password-input";

export function LoginForm() {
  const [state, action, pending] = useActionState(loginAction, undefined);
  const error = state?.error;
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

  useEffect(() => {
    const firstEmpty = [emailRef.current, passwordRef.current].find((el) => el && !el.value);
    (firstEmpty ?? emailRef.current)?.focus();
  }, []);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (submittingRef.current) {
      e.preventDefault();
      return;
    }
    submittingRef.current = true;
  }

  const invalid = {
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? "login-error" : undefined,
  };

  return (
    <form action={action} onSubmit={handleSubmit} className="flex flex-col gap-5">
      <FormField label="Email" id="email">
        <Input ref={emailRef} id="email" name="email" type="email" autoComplete="email" required className="h-9" {...invalid} />
      </FormField>
      <FormField label="Password" id="password">
        <PasswordInput
          ref={passwordRef}
          id="password"
          name="password"
          autoComplete="current-password"
          required
          className="h-9"
          {...invalid}
        />
      </FormField>
      {error && (
        <p id="login-error" role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
          <AlertCircle className="size-4 shrink-0" /> {error}
        </p>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending ? (
          <>
            <Loader2Icon className="size-4 animate-spin" />
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </Button>
      <p className="text-sm text-muted-foreground">
        New to Moppo ERP?{" "}
        <Link href="/signup" className="text-primary underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </form>
  );
}
