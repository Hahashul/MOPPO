import { notFound } from "next/navigation";
import { getNoteAction } from "@/backend/modules/notes/actions";
import { KIND_LABEL } from "@/frontend/features/notes/labels";
import { PrintNote } from "@/frontend/features/notes/PrintNote";
import { formatDay } from "@/frontend/features/stock/format";

export const metadata = { title: "Print note" };

export default async function PrintNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = await getNoteAction({ id });
  if (!note.ok) {
    if (note.error.code === "NOT_FOUND") notFound();
    throw new Error(note.error.message);
  }
  const { data } = note;
  return (
    <PrintNote
      note={data}
      title={KIND_LABEL[data.kind]}
      back={{ href: `/notes/${data.id}`, label: "Back to note" }}
      against={`Against invoice ${data.invoiceNumber} dated ${formatDay(data.invoiceDate)}`}
    />
  );
}
