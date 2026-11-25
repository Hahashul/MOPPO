import { getSession } from "@/backend/auth/session";
import { redirect } from "next/navigation";
import { AppShell } from "@/frontend/components/ui/moppo/app-shell";

interface ShellProps {
  children: React.ReactNode;
  breadcrumbItems?: { label: string; href?: string }[];
}

export default async function WithShell({ children, breadcrumbItems }: ShellProps) {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <AppShell user={{ name: session.user.name, email: session.user.email }} breadcrumbItems={breadcrumbItems}>
      {children}
    </AppShell>
  );
}