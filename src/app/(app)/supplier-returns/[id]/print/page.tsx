import { notFound } from "next/navigation";
import { getSupplierReturnAction } from "@/backend/modules/notes/actions";
import { notePaper } from "@/frontend/features/print/paper";
import { PrintPaper } from "@/frontend/features/print/PrintPaper";
import { formatDay } from "@/frontend/features/stock/format";
import { managerOnly } from "../../../purchases/manager-only";

// The page title is the document number, so a saved PDF gets a useful name.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await getSupplierReturnAction({ id });
  const number = doc.ok ? doc.data.number : null;
  return { title: number ? { absolute: number } : "Print supplier return" };
}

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
    <PrintPaper
      paper={notePaper(data, {
        title: "Supplier return",
        back: { href: `/supplier-returns/${data.id}`, label: "Back to return" },
        against: `Against your bill ${data.billNo} dated ${formatDay(data.billDate)}`,
        ask: "Please send your credit note for these goods.",
      })}
    />
  );
}
