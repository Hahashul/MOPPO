import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";

/** Staff have no purchase pages (docs/T12_PLAN.md section 7). */
export async function managerOnly() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");
}
