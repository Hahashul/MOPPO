import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return <WithShell pageTitle="Contact">{children}</WithShell>;
}