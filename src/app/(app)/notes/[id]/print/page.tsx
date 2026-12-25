import { notFound } from "next/navigation";
import { getNoteAction } from "@/backend/modules/notes/actions";
import { PrintNote } from "@/frontend/features/notes/PrintNote";

export const metadata = { title: "Print note" };

export default async function PrintNotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const note = await getNoteAction({ id });
  if (!note.ok) {
    if (note.error.code === "NOT_FOUND") notFound();
    throw new Error(note.error.message);
  }
  return <PrintNote note={note.data} />;
}
