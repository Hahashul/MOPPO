import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { SignupForm } from "@/frontend/features/auth/SignupForm";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/frontend/components/ui/card";
import { Building2Icon } from "lucide-react";

export default async function SignupPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");

  return (
    <main className="mx-auto flex min-h-screen max-w-[400px] flex-col justify-center gap-6 p-6">
      <Card className="w-full shadow-elevation-1">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
            <Building2Icon className="size-6 text-primary" />
          </div>
          <CardTitle className="text-2xl font-semibold">Welcome to Moppo</CardTitle>
          <CardDescription>Set up your business in a minute.</CardDescription>
        </CardHeader>
        <CardContent>
          <SignupForm />
        </CardContent>
      </Card>
    </main>
  );
}