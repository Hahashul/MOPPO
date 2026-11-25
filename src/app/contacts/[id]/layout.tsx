import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return (
    <WithShell breadcrumbItems={[
      { label: "Contacts", href: "/contacts" },
      { label: "Contact" }
    ]}>
      {children}
    </WithShell>
  );
}