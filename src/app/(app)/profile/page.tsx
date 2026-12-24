import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getProfile } from "@/backend/modules/auth/service";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { ProfileForms } from "@/frontend/features/auth/ProfileForms";

export const metadata = { title: "Profile" };

export default async function ProfilePage() {
  const session = await getSession();
  if (!session) redirect("/login");

  return (
    <div className="space-y-6">
      <PageHeader title="Profile" />
      <ProfileForms profile={getProfile(session)} />
    </div>
  );
}
