import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";

/** Staff have no purchase pages. */
export async function managerOnly() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");
}
