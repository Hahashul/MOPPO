"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { AlertCircle, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { signupAction } from "@/backend/modules/auth/actions";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { PasswordInput } from "@/frontend/components/moppo/password-input";
import { Separator } from "@/frontend/components/ui/separator";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, undefined);
  const error = state?.error;
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (error) {
      toast.error(error);
    }
  }, [error]);

  useEffect(() => {
    if (!pending) submittingRef.current = false;
  }, [pending]);

  useEffect(() => {
    const inputs = [
      nameRef.current,
      emailRef.current,
      passwordRef.current,
      companyRef.current,
    ];
    const firstEmpty = inputs.find((el) => el && !el.value);
    (firstEmpty ?? nameRef.current)?.focus();
  }, []);

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    if (submittingRef.current) {
      e.preventDefault();
      return;
    }
    submittingRef.current = true;
  }

  return (
    <form action={action} onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">
          Your name <span className="text-destructive" aria-hidden="true">*</span>
        </Label>
        <Input
          ref={nameRef}
          id="name"
          name="name"
          autoComplete="name"
          required
          className="h-9"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "signup-error" : undefined}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">
          Email <span className="text-destructive" aria-hidden="true">*</span>
        </Label>
        <Input
          ref={emailRef}
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="h-9"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "signup-error" : undefined}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">
          Password <span className="text-destructive" aria-hidden="true">*</span>
        </Label>
        <PasswordInput
          ref={passwordRef}
          id="password"
          name="password"
          autoComplete="new-password"
          minLength={8}
          required
          className="h-9"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "signup-error" : undefined}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="companyName">
          Company name <span className="text-destructive" aria-hidden="true">*</span>
        </Label>
        <Input
          ref={companyRef}
          id="companyName"
          name="companyName"
          autoComplete="organization"
          required
          className="h-9"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "signup-error" : undefined}
        />
      </div>
      <div className="space-y-2">
        <div className="flex items-start gap-2">
          <Checkbox
            id="terms"
            name="terms"
            required
            className="mt-1 h-4 w-4 border-input data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
          />
          <Label htmlFor="terms" className="text-sm text-muted-foreground cursor-pointer">
            I agree to the Terms of Service and Privacy Policy{" "}
            <span className="text-destructive" aria-hidden="true">*</span>
          </Label>
        </div>
      </div>
      {error && (
        <Alert variant="destructive" className="text-sm" id="signup-error" role="alert">
          <AlertDescription className="flex items-center gap-1 text-xs">
            <AlertCircle className="size-3" /> Could not create account. Please try again.
          </AlertDescription>
        </Alert>
      )}
      <Button
        type="submit"
        className="w-full"
        disabled={pending}
        aria-disabled={pending}
      >
        {pending ? (
          <>
            <Loader2Icon className="size-4 mr-2 animate-spin" />
            Creating…
          </>
        ) : (
          "Create account"
        )}
      </Button>
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <Separator />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-card px-2 text-muted-foreground">or</span>
        </div>
      </div>
      <Link href="/login">
        <Button type="button" variant="secondary" className="w-full">
          Sign in
        </Button>
      </Link>
    </form>
  );
}
