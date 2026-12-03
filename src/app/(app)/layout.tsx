import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { AppShell } from "@/frontend/components/moppo/app-shell";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <AppShell user={{ name: session.user.name, email: session.user.email }}>
      {children}
    </AppShell>
  );
}
