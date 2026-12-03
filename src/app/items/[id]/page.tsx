import { notFound, redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { getItem } from "@/backend/modules/items/service";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds, listUnits } from "@/backend/modules/item-setup/service";
import { ItemForm } from "@/frontend/features/items/ItemForm";
import { ItemArchiveButton } from "@/frontend/features/items/ItemArchiveButton";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";
import type {
  CustomFieldDef,
  CustomValues,
} from "@/frontend/features/custom-fields/CustomFieldInputs";

export default async function EditItemPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");

  const [item, fields, allKinds, allUnits] = await Promise.all([
    getItem(session.companyId, id),
    listFields(session.companyId, "ITEM"),
    listKinds(session.companyId, { includeHidden: true }),
    listUnits(session.companyId, { includeHidden: true }),
  ]);
  if (!item) notFound();

  const defs: CustomFieldDef[] = fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    options: Array.isArray(f.options) ? (f.options as string[]) : [],
    isRequired: f.isRequired,
  }));

  // Keep the current type/unit selectable even if it was archived later.
  const kindOptions = allKinds
    .filter((k) => k.isActive || k.id === item.kindId)
    .map((k) => ({ id: k.id, name: k.name }));
  const unitOptions = allUnits
    .filter((u) => u.isActive || u.id === item.unitId)
    .map((u) => ({ id: u.id, name: u.name }));

  const saved = (item.customFields ?? {}) as Record<string, unknown>;
  const initialCustom: CustomValues = {};
  for (const f of defs) {
    const raw = saved[f.key];
    initialCustom[f.key] =
      f.type === "BOOLEAN"
        ? raw === true
        : raw === undefined || raw === null
          ? ""
          : String(raw);
  }

  return (
    <div className="space-y-6 max-w-[800px]">
      <PageHeader
        title={item.name}
        caption={item.isActive ? `SKU ${item.sku}` : "This item is archived."}
      />
      <ItemForm
        mode="edit"
        itemId={item.id}
        initial={{
          name: item.name,
          sku: item.sku,
          hsn: item.hsn ?? "",
          kindId: item.kindId,
          unitId: item.unitId,
          taxRate: String(item.taxRate),
          salePrice: String(item.salePrice),
          costPrice: String(item.costPrice),
          reorderLevel: String(item.reorderLevel),
        }}
        initialCustom={initialCustom}
        customFields={defs}
        kinds={kindOptions}
        units={unitOptions}
        archiveAction={
          session.role !== "STAFF" ? (
            <ItemArchiveButton
              id={item.id}
              name={item.name}
              isActive={item.isActive}
              redirectTo="/items"
              size="default"
            />
          ) : null
        }
      />
    </div>
  );
}
