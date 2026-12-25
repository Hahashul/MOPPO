import { notFound } from "next/navigation";
import { getSupplierReturnAction } from "@/backend/modules/notes/actions";
import { SupplierReturnViewPage } from "@/frontend/features/supplier-returns/SupplierReturnViewPage";
import { managerOnly } from "../../purchases/manager-only";

export const metadata = { title: "Supplier return" };

export default async function SupplierReturnPage({ params }: { params: Promise<{ id: string }> }) {
  await managerOnly();
  const { id } = await params;
  const note = await getSupplierReturnAction({ id });
  if (!note.ok) {
    if (note.error.code === "NOT_FOUND") notFound();
    throw new Error(note.error.message);
  }
  return <SupplierReturnViewPage note={note.data} />;
}
