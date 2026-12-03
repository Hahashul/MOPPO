import { LoginForm } from "@/frontend/features/auth/LoginForm";

export default function LoginPage() {
  return (
    <>
      <h1 className="mb-8 text-2xl font-semibold text-foreground">Sign in to Moppo</h1>
      <LoginForm />
    </>
  );
}
