"use client";

import Link from "next/link";
import { useActionState, useEffect } from "react";
import { Loader2Icon } from "lucide-react";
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

  useEffect(() => {
    if (error) {
      toast.error(error);
    }
  }, [error]);

  return (
    <form action={action} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="name">Your name</Label>
        <Input id="name" name="name" autoComplete="name" required autoFocus className="h-9" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required className="h-9" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={8} required className="h-9" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="companyName">Company name</Label>
        <Input id="companyName" name="companyName" autoComplete="organization" required className="h-9" />
      </div>
      <div className="space-y-2">
        <div className="flex items-start gap-2">
          <Checkbox id="terms" name="terms" required className="mt-1 h-4 w-4 border-input data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground" />
          <Label htmlFor="terms" className="text-sm text-muted-foreground cursor-pointer">
            I agree to the Terms of Service and Privacy Policy
          </Label>
        </div>
      </div>
      {error && (
        <Alert variant="destructive" className="text-sm">
          <AlertDescription>Could not create account. Please try again.</AlertDescription>
        </Alert>
      )}
      <Button type="submit" className="w-full" disabled={pending}>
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