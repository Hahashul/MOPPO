import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { SaleForm } from "@/frontend/features/sales/SaleForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "New invoice" };

export default async function NewSalePage() {
  const company = await getCompanyProfileAction();
  if (!company.ok) throw new Error(company.error.message);
  const { complete, can } = company.data;

  return <SaleForm sale={null} today={indiaToday()} company={{ complete, canEdit: can.edit }} />;
}
