import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (session) redirect("/dashboard");

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-muted p-10 lg:flex">
        <span className="text-lg font-semibold text-foreground">Moppo</span>
        <p className="text-sm text-muted-foreground">Stock, purchases, production and GST billing in one place.</p>
      </div>
      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[360px]">
          <span className="mb-8 block text-lg font-semibold text-foreground lg:hidden">Moppo</span>
          {children}
        </div>
      </div>
    </main>
  );
}
