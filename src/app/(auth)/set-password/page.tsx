import { getSession } from "@/backend/auth/session";
import { logoutAction } from "@/backend/modules/auth/actions";
import { Button } from "@/frontend/components/ui/button";
import { SetPasswordForm } from "@/frontend/features/team/SetPasswordForm";

export const metadata = { title: "Set password" };

export default async function SetPasswordPage() {
  const session = await getSession();
  if (session) {
    return (
      <>
        <h1 className="mb-4 text-2xl font-semibold text-foreground">You&apos;re signed in as {session.user.name}</h1>
        <p className="mb-8 text-sm text-foreground">This password link was not used. Sign out, then open the link again.</p>
        <form action={logoutAction}>
          <Button type="submit" className="h-10 w-full">Sign out</Button>
        </form>
      </>
    );
  }
  return (
    <>
      <h1 className="mb-8 text-2xl font-semibold text-foreground">Choose your password</h1>
      <SetPasswordForm />
    </>
  );
}
