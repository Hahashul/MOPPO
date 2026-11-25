import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return <WithShell>{children}</WithShell>;
}