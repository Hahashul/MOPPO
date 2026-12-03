import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listRecordActivity } from "@/backend/database/audit";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds } from "@/backend/modules/item-setup/service";
import { getItem } from "@/backend/modules/items/service";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";
import { ItemView } from "@/frontend/features/items/ItemView";

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const [item, kinds, fields, activity] = await Promise.all([
    getItem(session.companyId, id),
    listKinds(session.companyId, { includeHidden: true }),
    listFields(session.companyId, "ITEM"),
    listRecordActivity(session.companyId, "Item", id),
  ]);
  if (!item) notFound();

  return (
    <ItemView
      item={item}
      kinds={kinds.map((k) => ({ id: k.id, name: k.name }))}
      fields={toFieldDefs(fields)}
      activity={activity}
      canArchive={session.role !== "STAFF"}
    />
  );
}
