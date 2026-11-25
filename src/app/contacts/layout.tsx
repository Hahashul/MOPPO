import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function ContactsLayout({ children }: { children: React.ReactNode }) {
  return (
    <WithShell breadcrumbItems={[{ label: "Contacts", href: "/contacts" }]}>
      {children}
    </WithShell>
  );
}