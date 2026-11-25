import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { LoginForm } from "@/frontend/features/auth/LoginForm";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/frontend/components/ui/card";
import { LockIcon } from "lucide-react";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");

  return (
    <main className="mx-auto flex min-h-screen max-w-[400px] flex-col justify-center gap-6 p-6">
      <Card className="w-full shadow-elevation-1">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
            <LockIcon className="size-6 text-primary" />
          </div>
          <CardTitle className="text-2xl font-semibold">Welcome back</CardTitle>
          <CardDescription>Sign in to Moppo.</CardDescription>
        </CardHeader>
        <CardContent>
          <LoginForm />
        </CardContent>
      </Card>
    </main>
  );
}