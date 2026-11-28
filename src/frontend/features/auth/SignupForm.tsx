"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { AlertCircle, Eye, EyeOff, Loader2Icon } from "lucide-react";
import { toast } from "sonner";
import { signupAction } from "@/backend/modules/auth/actions";
import { Button } from "@/frontend/components/ui/button";
import { Input } from "@/frontend/components/ui/input";
import { Label } from "@/frontend/components/ui/label";
import { Separator } from "@/frontend/components/ui/separator";
import { Checkbox } from "@/frontend/components/ui/checkbox";
import { Alert, AlertDescription } from "@/frontend/components/ui/alert";

export function SignupForm() {
  const [state, action, pending] = useActionState(signupAction, undefined);
  const error = state?.error;
  const [showPassword, setShowPassword] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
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

  function handlePasswordKey(e: React.KeyboardEvent<HTMLInputElement>) {
    setCapsLock(e.getModifierState("CapsLock"));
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
        <div className="relative">
          <Input
            ref={passwordRef}
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={8}
            required
            className="h-9 pr-12"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "signup-error" : undefined}
            onKeyDown={handlePasswordKey}
            onKeyUp={handlePasswordKey}
            onBlur={() => setCapsLock(false)}
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowPassword((v) => !v)}
            className="absolute inset-y-0 right-0 flex size-10 items-center justify-center text-muted-foreground/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          >
            {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {capsLock && (
          <p aria-live="polite" className="flex items-center gap-1 text-xs text-warning">
            <AlertCircle className="size-3" /> Caps Lock is on — passwords are case-sensitive.
          </p>
        )}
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
