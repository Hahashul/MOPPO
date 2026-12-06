import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { CompanyDetails, CompanyForm } from "@/frontend/features/company/CompanyForm";

export default async function CompanyPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const res = await getCompanyProfileAction();
  if (!res.ok) throw new Error(res.error.message);

  return res.data.can.edit ? <CompanyForm initial={res.data} /> : <CompanyDetails profile={res.data} />;
}
