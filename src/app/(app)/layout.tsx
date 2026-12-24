import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { AppShell } from "@/frontend/components/moppo/app-shell";
import { NAV_GROUPS_COOKIE, parseOpenGroups } from "@/frontend/components/moppo/nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const saved = (await cookies()).get(NAV_GROUPS_COOKIE)?.value;

  return (
    <AppShell
      user={{ name: session.user.name, email: session.user.email }}
      role={session.role}
      companyName={session.companyName}
      openGroups={parseOpenGroups(saved)}
    >
      {children}
    </AppShell>
  );
}
