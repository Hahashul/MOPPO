"use client";

import { useActionState } from "react";
import { changePasswordAction, updateProfileAction, type FormState } from "@/backend/modules/auth/actions";
import { Button } from "@/frontend/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { Input } from "@/frontend/components/ui/input";
import { FormField } from "@/frontend/components/moppo/form-field";
import { PasswordInput } from "@/frontend/components/moppo/password-input";

function Result({ id, state }: { id: string; state: FormState }) {
  if (state?.error) {
    return (
      <p id={id} role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  }
  return (
    <p id={id} role="status" className="text-sm text-success empty:hidden">
      {state?.success}
    </p>
  );
}

export function ProfileForms({ profile }: { profile: { name: string; email: string } }) {
  const [details, saveDetails, savingDetails] = useActionState(updateProfileAction, undefined);
  const [password, savePassword, savingPassword] = useActionState(changePasswordAction, undefined);

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          {/* key: show the saved name again after the server re-renders */}
          <form key={profile.name} action={saveDetails} className="flex flex-col gap-5">
            <FormField label="Name" id="name">
              <Input
                id="name"
                name="name"
                autoComplete="name"
                defaultValue={profile.name}
                maxLength={80}
                required
                className="h-9"
                aria-describedby="details-result"
              />
            </FormField>
            <FormField label="Email" id="email" hint="Your sign-in email cannot be changed here.">
              <Input id="email" type="email" value={profile.email} readOnly className="h-9 bg-muted text-muted-foreground" />
            </FormField>
            <Result id="details-result" state={details} />
            <div className="flex justify-end">
              <Button type="submit" disabled={savingDetails}>
                {savingDetails ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={savePassword} className="flex flex-col gap-5">
            <FormField label="Current password" id="currentPassword">
              <PasswordInput id="currentPassword" name="currentPassword" autoComplete="current-password" required className="h-9" />
            </FormField>
            <FormField label="New password" id="newPassword" hint="At least 8 characters.">
              <PasswordInput id="newPassword" name="newPassword" autoComplete="new-password" minLength={8} required className="h-9" />
            </FormField>
            <FormField label="Confirm new password" id="confirmPassword">
              <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" minLength={8} required className="h-9" />
            </FormField>
            <Result id="password-result" state={password} />
            <div className="flex justify-end">
              <Button type="submit" disabled={savingPassword}>
                {savingPassword ? "Changing…" : "Change password"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
