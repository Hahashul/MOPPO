import { notFound } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getNoteAction } from "@/backend/modules/notes/actions";
import { NoteViewPage } from "@/frontend/features/notes/NoteViewPage";

export const metadata = { title: "Note" };

export default async function NotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [note, session] = await Promise.all([getNoteAction({ id }), getSession()]);
  if (!note.ok) {
    if (note.error.code === "NOT_FOUND") notFound();
    throw new Error(note.error.message);
  }
  return <NoteViewPage note={note.data} canManage={session !== null && session.role !== "STAFF"} />;
}
