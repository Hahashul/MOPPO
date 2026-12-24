import { notFound, redirect } from "next/navigation";
import { getCompanyProfileAction } from "@/backend/modules/company/actions";
import { getPurchaseAction } from "@/backend/modules/purchases/actions";
import { PurchaseForm } from "@/frontend/features/purchases/PurchaseForm";
import { indiaToday } from "@/frontend/features/stock/format";
import { managerOnly } from "../../manager-only";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ receive?: string }> };

export const metadata = { title: "Edit bill" };

export default async function EditPurchasePage({ params, searchParams }: Props) {
  await managerOnly();
  const { id } = await params;
  const [bill, company, { receive }] = await Promise.all([getPurchaseAction(id), getCompanyProfileAction(), searchParams]);
  if (!bill.ok) {
    if (bill.error.code === "NOT_FOUND") notFound();
    throw new Error(bill.error.message);
  }
  if (bill.data.status !== "DRAFT") redirect(`/purchases/${id}`);
  if (!company.ok) throw new Error(company.error.message);
  const { complete, can, stateName } = company.data;

  return (
    <PurchaseForm
      key={id}
      bill={bill.data}
      today={indiaToday()}
      company={{ complete, canEdit: can.edit, stateName }}
      receiveNow={receive === "1"}
    />
  );
}
