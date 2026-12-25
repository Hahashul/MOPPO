import { notFound } from "next/navigation";
import { getSupplierReturnAction } from "@/backend/modules/notes/actions";
import { PrintNote } from "@/frontend/features/notes/PrintNote";
import { formatDay } from "@/frontend/features/stock/format";
import { managerOnly } from "../../../purchases/manager-only";

export const metadata = { title: "Print supplier return" };

export default async function PrintSupplierReturnPage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const { id } = await params;
  const note = await getSupplierReturnAction({ id });
  if (!note.ok) {
    if (note.error.code === "NOT_FOUND") notFound();
    throw new Error(note.error.message);
  }
  const { data } = note;
  return (
    <PrintNote
      note={data}
      title="Supplier return"
      back={{ href: `/supplier-returns/${data.id}`, label: "Back to return" }}
      against={`Against your bill ${data.billNo} dated ${formatDay(data.billDate)}`}
      ask="Please send your credit note for these goods."
    />
  );
}
