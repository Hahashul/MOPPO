"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { AlertCircle, Loader2Icon } from "lucide-react";
import { signupAction } from "@/backend/modules/auth/actions";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PasswordInput } from "@/frontend/components/moppo/password-input";

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, undefined);
  const error = state?.error;
  const formRef = useRef<HTMLFormElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

  useEffect(() => {
    const inputs = Array.from(formRef.current?.querySelectorAll("input") ?? []);
    (inputs.find((el) => !el.value) ?? inputs[0])?.focus();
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
    "aria-describedby": error ? "signup-error" : undefined,
  };

  return (
    <form ref={formRef} action={action} onSubmit={handleSubmit} className="flex flex-col gap-5">
      <FormField label="Your name" id="name">
        <Input id="name" name="name" autoComplete="name" required className="h-9" {...invalid} />
      </FormField>
      <FormField label="Company name" id="companyName">
        <Input id="companyName" name="companyName" autoComplete="organization" required className="h-9" {...invalid} />
      </FormField>
      <FormField label="Email" id="email">
        <Input id="email" name="email" type="email" autoComplete="email" required className="h-9" {...invalid} />
      </FormField>
      <FormField label="Password" id="password" hint="At least 8 characters.">
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          minLength={8}
          required
          className="h-9"
          {...invalid}
        />
      </FormField>
      {error && (
        <p id="signup-error" role="alert" className="flex items-start gap-1.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" /> {error}
        </p>
      )}
      <Button type="submit" className="h-10 w-full" disabled={pending}>
        {pending ? (
          <>
            <Loader2Icon className="size-4 animate-spin" />
            Creating account…
          </>
        ) : (
          "Create account"
        )}
      </Button>
      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link href="/login" className="text-primary underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}
