import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <WithShell pageTitle="Dashboard">{children}</WithShell>;
}