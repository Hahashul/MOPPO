import { notFound, redirect } from "next/navigation";
import { getChallanAction } from "@/backend/modules/challans/actions";
import { ChallanForm } from "@/frontend/features/challans/ChallanForm";
import { indiaToday } from "@/frontend/features/stock/format";

export const metadata = { title: "Edit delivery challan" };

export default async function EditChallanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await getChallanAction(id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  if (!res.data.can.edit) redirect(`/challans/${id}`);
  return <ChallanForm challan={res.data} today={indiaToday()} />;
}
