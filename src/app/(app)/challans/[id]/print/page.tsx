import Link from "next/link";
import { notFound } from "next/navigation";
import { getChallanAction } from "@/backend/modules/challans/actions";
import { Button } from "@/frontend/components/ui/button";
import { challanPaper } from "@/frontend/features/print/paper";
import { PrintPaper } from "@/frontend/features/print/PrintPaper";

// The page title is the document number, so a saved PDF gets a useful name.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const res = await getChallanAction((await params).id);
  return { title: res.ok ? { absolute: res.data.number } : "Print delivery challan" };
}

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ prices?: string }> };

export default async function PrintChallanPage({ params, searchParams }: Props) {
  const { id } = await params;
  const res = await getChallanAction(id);
  if (!res.ok) {
    if (res.error.code === "NOT_FOUND") notFound();
    throw new Error(res.error.message);
  }
  const prices = (await searchParams).prices !== "0";
  return (
    <PrintPaper
      paper={challanPaper(res.data, prices)}
      options={
        <Button variant="outline" nativeButton={false} render={<Link href={`/challans/${id}/print${prices ? "?prices=0" : ""}`} replace />}>
          {prices ? "Hide prices" : "Show prices"}
        </Button>
      }
    />
  );
}
