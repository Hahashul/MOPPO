import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { CompanyDetails, CompanyForm } from "@/frontend/features/company/CompanyForm";
import { DeleteCompany } from "@/frontend/features/company/DeleteCompany";

export const metadata = { title: "Company" };

export default async function CompanyPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const res = await getCompanyProfileAction();
  if (!res.ok) throw new Error(res.error.message);

  if (!res.data.can.edit) return <CompanyDetails profile={res.data} />;
  return (
    <div className="space-y-6">
      <CompanyForm initial={res.data} />
      {res.data.can.delete && (
        // Same columns as the form above, so the card lines up with its cards.
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <DeleteCompany name={res.data.name} />
        </div>
      )}
    </div>
  );
}
