import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { canSeeCosts } from "@/backend/lib/authorize";
import { listRecordActivity } from "@/backend/database/audit";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds } from "@/backend/modules/item-setup/service";
import { getItem } from "@/backend/modules/items/service";
import { getOnOrderAction } from "@/backend/modules/purchase-orders/actions";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";
import { ItemView } from "@/frontend/features/items/ItemView";

export const metadata = { title: "Item" };

export default async function ItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const [item, kinds, fields, activity] = await Promise.all([
    getItem(session.companyId, id, canSeeCosts(session.role)),
    listKinds(session.companyId, { includeHidden: true }),
    listFields(session.companyId, "ITEM"),
    listRecordActivity(session.companyId, "Item", id, 10, canSeeCosts(session.role)),
  ]);
  if (!item) notFound();
  // Purchase orders are for owner and admin only.
  const onOrder = session.role === "STAFF" ? null : await getOnOrderAction(id);

  return (
    <ItemView
      item={item}
      kinds={kinds.map((k) => ({ id: k.id, name: k.name }))}
      fields={toFieldDefs(fields)}
      activity={activity}
      onOrder={onOrder?.ok ? onOrder.data : null}
      canManage={session.role !== "STAFF"}
    />
  );
}
