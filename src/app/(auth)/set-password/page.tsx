import { SetPasswordForm } from "@/frontend/features/team/SetPasswordForm";

export const metadata = { title: "Set password" };

export default function SetPasswordPage() {
  return (
    <>
      <h1 className="mb-8 text-2xl font-semibold text-foreground">Choose your password</h1>
      <SetPasswordForm />
    </>
  );
}
