import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";

// Print views have no sidebar, breadcrumb or account menu; they still need a signed-in person.
export default async function PrintLayout({ children }: { children: React.ReactNode }) {
  if (!(await getSession())) redirect("/login");
  return <main className="min-h-screen bg-white text-neutral-900">{children}</main>;
}
