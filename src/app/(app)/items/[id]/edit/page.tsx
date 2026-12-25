import { notFound, redirect } from "next/navigation";
import { searchProducibleItemsAction } from "@/backend/modules/production/actions";
import { getSession } from "@/backend/auth/session";
import { canSeeCosts } from "@/backend/lib/authorize";
import { getItem } from "@/backend/modules/items/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds, listUnits } from "@/backend/modules/item-setup/service";
import { ItemForm } from "@/frontend/features/items/ItemForm";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { RecordName } from "@/frontend/components/moppo/record-name";
import { initialCustomValues, toFieldDefs } from "@/frontend/features/custom-fields/defs";

export const metadata = { title: "Edit item" };

export default async function EditItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const [item, fields, allKinds, allUnits] = await Promise.all([
    getItem(session.companyId, id, canSeeCosts(session.role)),
    listFields(session.companyId, "ITEM"),
    listKinds(session.companyId, { includeHidden: true }),
    listUnits(session.companyId, { includeHidden: true }),
  ]);
  if (!item) notFound();

  const defs = toFieldDefs(fields);
  const producible = await searchProducibleItemsAction({ q: item.name.slice(0, 100), limit: 50 });
  const made = producible.ok && producible.data.some((i) => i.id === item.id && i.hasActiveRecipe);

  // Keep the current type/unit selectable even if it was archived later.
  const kindOptions = allKinds
    .filter((k) => k.isActive || k.id === item.kindId)
    .map((k) => ({ id: k.id, name: k.name }));
  const unitOptions = allUnits
    .filter((u) => u.isActive || u.id === item.unitId)
    .map((u) => ({ id: u.id, name: u.name, wholeNumbers: u.wholeNumbers }));

  const initialCustom = initialCustomValues(defs, item.customFields);

  return (
    <div className="space-y-6">
      <RecordName name={item.name} />
      <PageHeader title={`Edit ${item.name}`} />
      <ItemForm
        canSetup={session.role !== "STAFF"}
        mode="edit"
        made={made}
        itemId={item.id}
        initial={{
          name: item.name,
          sku: item.sku,
          hsn: item.hsn ?? "",
          kindId: item.kindId,
          unitId: item.unitId,
          taxRate: String(item.taxRate),
          salePrice: String(item.salePrice),
          costPrice: session.role === "STAFF" ? null : String(item.costPrice),
          reorderLevel: String(item.reorderLevel),
        }}
        initialCustom={initialCustom}
        customFields={defs}
        kinds={kindOptions}
        units={unitOptions}
      />
    </div>
  );
}
