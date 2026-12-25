import { notFound } from "next/navigation";
import { getChallanAction } from "@/backend/modules/challans/actions";
import { ChallanViewPage } from "@/frontend/features/challans/ChallanViewPage";

export const metadata = { title: "Delivery challan" };

export default async function ChallanPage({ params }: { params: Promise<{ id: string }> }) {
  const res = await getChallanAction((await params).id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  return <ChallanViewPage challan={res.data} />;
}
