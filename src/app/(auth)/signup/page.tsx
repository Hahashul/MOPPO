import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { SignupForm } from "@/frontend/features/auth/SignupForm";

export const metadata = { title: "Sign up" };

export default async function SignupPage() {
  if (await getSession()) redirect("/dashboard");
  return (
    <>
      <h1 className="mb-8 text-2xl font-semibold text-foreground">Create your account</h1>
      <SignupForm />
    </>
  );
}
