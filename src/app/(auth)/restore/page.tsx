import { redirect } from "next/navigation";
import { getDeletedCompany } from "@/backend/modules/company/actions";
import { longDay } from "@/frontend/features/company/dates";
import { RestoreCompany } from "@/frontend/features/company/RestoreCompany";

export const metadata = { title: "Restore company" };

export default async function RestorePage() {
  const company = await getDeletedCompany();
  if (!company) redirect("/login");

  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold text-foreground">Restore company</h1>
      <p className="mb-8 text-sm text-foreground">
        {company.name} was deleted on {longDay(company.deletedAt)}. It will be erased after {longDay(company.restoreUntil)}.
      </p>
      <RestoreCompany />
    </>
  );
}
