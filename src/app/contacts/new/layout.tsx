import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function NewContactLayout({ children }: { children: React.ReactNode }) {
  return (
    <WithShell breadcrumbItems={[
      { label: "Contacts", href: "/contacts" },
      { label: "Add contact" }
    ]}>
      {children}
    </WithShell>
  );
}