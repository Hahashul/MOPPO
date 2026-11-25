import WithShell from "@/frontend/components/ui/moppo/with-shell";

export default function ContactsLayout({ children }: { children: React.ReactNode }) {
  return <WithShell pageTitle="Contacts">{children}</WithShell>;
}