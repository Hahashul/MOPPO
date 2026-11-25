import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function NewContactLayout({ children }: { children: React.ReactNode }) {
  return <WithShell pageTitle="Add contact">{children}</WithShell>;
}