import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { LoginForm } from "@/frontend/features/auth/LoginForm";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/frontend/components/ui/card";
import { Building2Icon } from "lucide-react";
import { Badge } from "@/frontend/components/ui/badge";

export default async function LoginPage() {
  const session = await getSession();
  if (session) redirect("/dashboard");

  return (
    <main className="min-h-screen flex">
      {/* Left branded panel - 48% (min 420px, max 560px) */}
      <div className="hidden lg:flex lg:w-[48%] min-w-[420px] max-w-[560px] flex-col items-center justify-center bg-primary text-primary-foreground p-12">
        <div className="flex-1 flex flex-col items-center justify-center text-center max-w-xl mx-auto">
          <div className="mb-8">
            <Building2Icon className="size-24 mx-auto text-primary-foreground" />
          </div>
          <h1 className="text-3xl font-semibold text-primary-foreground mb-4">Welcome back</h1>
          <p className="text-lg text-primary-foreground/85 mb-8 max-w-md mx-auto">
            Sign in to your Moppo workspace
          </p>
          <Badge variant="outline" className="text-primary-foreground border-primary-foreground/20 mx-auto">
            v1.0
          </Badge>
        </div>
      </div>

      {/* Right card panel - 52% */}
      <div className="flex-1 flex items-center justify-center p-12 lg:p-16">
        <Card className="w-full max-w-[420px] mx-auto shadow-elevation-1">
          <CardHeader className="text-center">
            <CardTitle className="text-2xl font-semibold">Welcome back</CardTitle>
            <CardDescription>Enter your credentials to continue</CardDescription>
          </CardHeader>
          <CardContent>
            <LoginForm />
          </CardContent>
        </Card>
      </div>
    </main>
  );
}