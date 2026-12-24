import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listTeamAction } from "@/backend/modules/team/actions";
import { TeamPage } from "@/frontend/features/team/TeamPage";

export const metadata = { title: "Team & roles" };

export default async function Page() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "OWNER") redirect("/dashboard");

  const res = await listTeamAction();
  if (!res.ok) throw new Error(res.error.message);

  // Server component: rendered once per request, so the clock read is stable.
  // eslint-disable-next-line react-hooks/purity
  return <TeamPage team={res.data} now={Date.now()} />;
}
