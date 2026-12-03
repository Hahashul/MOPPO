import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listContacts } from "@/backend/modules/contacts/service";
import { listItems } from "@/backend/modules/items/service";
import { Card, CardContent, CardHeader, CardTitle } from "@/frontend/components/ui/card";
import { PageHeader } from "@/frontend/components/moppo/page-header";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const [contacts, items] = await Promise.all([
    listContacts(session.companyId, {}),
    listItems(session.companyId, {}),
  ]);

  const stats = [
    { href: "/contacts", title: "Contacts", value: contacts.total, caption: "Active contacts" },
    { href: "/items", title: "Items", value: items.total, caption: "Active items" },
  ];

  return (
    <div className="space-y-6">
      <PageHeader title="Dashboard" caption="Welcome to Moppo. Your business overview will appear here." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {stats.map((s) => (
          <Link
            key={s.href}
            href={s.href}
            className="rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Card className="h-full transition-colors duration-120 hover:bg-muted">
              <CardHeader>
                <CardTitle>{s.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-2xl font-semibold text-foreground tabular-nums">{s.value}</p>
                <p className="text-sm text-muted-foreground">{s.caption}</p>
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
