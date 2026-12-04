import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { AppShell } from "@/frontend/components/moppo/app-shell";
import { DEFAULT_OPEN_GROUPS, NAV_GROUPS_COOKIE } from "@/frontend/components/moppo/nav";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect("/login");
  const saved = (await cookies()).get(NAV_GROUPS_COOKIE)?.value;

  return (
    <AppShell
      user={{ name: session.user.name, email: session.user.email }}
      openGroups={saved === undefined ? DEFAULT_OPEN_GROUPS : saved.split(",").filter(Boolean)}
    >
      {children}
    </AppShell>
  );
}
