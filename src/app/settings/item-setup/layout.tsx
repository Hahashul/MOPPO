import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function ItemSetupLayout({ children }: { children: React.ReactNode }) {
  return (
    <WithShell breadcrumbItems={[
      { label: "Settings", href: "/settings" },
      { label: "Item types & units" }
    ]}>
      {children}
    </WithShell>
  );
}