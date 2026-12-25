import { notFound } from "next/navigation";
import { getNoteAction } from "@/backend/modules/notes/actions";
import { KIND_LABEL } from "@/frontend/features/notes/labels";
import { notePaper } from "@/frontend/features/print/paper";
import { PrintPaper } from "@/frontend/features/print/PrintPaper";
import { formatDay } from "@/frontend/features/stock/format";

// The page title is the document number, so a saved PDF gets a useful name.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await getNoteAction({ id });
  const number = doc.ok ? doc.data.number : null;
  return { title: number ? { absolute: number } : "Print note" };
}

export default async function PrintNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = await getNoteAction({ id });
  if (!note.ok) {
    if (note.error.code === "NOT_FOUND") notFound();
    throw new Error(note.error.message);
  }
  const { data } = note;
  return (
    <PrintPaper
      paper={notePaper(data, {
        title: KIND_LABEL[data.kind],
        back: { href: `/notes/${data.id}`, label: "Back to note" },
        against: `Against invoice ${data.invoiceNumber} dated ${formatDay(data.invoiceDate)}`,
      })}
    />
  );
}
