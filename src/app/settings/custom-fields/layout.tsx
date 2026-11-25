import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function CustomFieldsLayout({ children }: { children: React.ReactNode }) {
  return (
    <WithShell breadcrumbItems={[
      { label: "Settings", href: "/settings" },
      { label: "Custom fields" }
    ]}>
      {children}
    </WithShell>
  );
}