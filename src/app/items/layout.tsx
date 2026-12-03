import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function ItemsLayout({ children }: { children: React.ReactNode }) {
  return <WithShell>{children}</WithShell>;
}
