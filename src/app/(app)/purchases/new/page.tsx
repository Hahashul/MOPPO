import { managerOnly } from "../manager-only";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { PurchaseForm } from "@/frontend/features/purchases/PurchaseForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "New bill" };

export default async function NewPurchasePage() {
  await managerOnly();
  const company = await getCompanyProfileAction();
  if (!company.ok) throw new Error(company.error.message);
  const { complete, can, stateName } = company.data;

  return <PurchaseForm bill={null} today={indiaToday()} company={{ complete, canEdit: can.edit, stateName }} />;
}
