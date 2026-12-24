import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronRightIcon } from "lucide-react";
import { getSession } from "@/backend/auth/session";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { settingsFor } from "@/frontend/components/moppo/nav";

export const metadata = { title: "Settings" };

export default async function SettingsPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" />
      <ul className="divide-y overflow-hidden rounded-lg border bg-card">
        {settingsFor(session.role).map(({ href, label, icon: Icon, disabled }) => (
          <li key={href}>
            {disabled ? (
              <div aria-disabled="true" className="flex h-12 items-center gap-3 px-4 text-sm text-muted-foreground opacity-50">
                <Icon className="size-[18px]" />
                {label}
              </div>
            ) : (
              <Link
                href={href}
                className="flex h-12 items-center gap-3 px-4 text-sm font-medium text-foreground transition-colors duration-120 outline-none hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <Icon className="size-[18px] text-muted-foreground" />
                {label}
                <ChevronRightIcon className="ml-auto size-4 text-muted-foreground" />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
