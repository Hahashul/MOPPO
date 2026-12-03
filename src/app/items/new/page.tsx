import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds, listUnits } from "@/backend/modules/item-setup/service";
import { ItemForm } from "@/frontend/features/items/ItemForm";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";
import type { CustomFieldDef } from "@/frontend/features/custom-fields/CustomFieldInputs";

export default async function NewItemPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const [fields, kinds, units] = await Promise.all([
    listFields(session.companyId, "ITEM"),
    listKinds(session.companyId),
    listUnits(session.companyId),
  ]);

  const defs: CustomFieldDef[] = fields.map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    options: Array.isArray(f.options) ? (f.options as string[]) : [],
    isRequired: f.isRequired,
  }));

  const kindOptions = kinds.map((k) => ({ id: k.id, name: k.name }));
  const unitOptions = units.map((u) => ({ id: u.id, name: u.name }));

  return (
    <div className="space-y-6 max-w-[800px]">
      <PageHeader title="Add item" caption="A new item in your catalogue." />
      <ItemForm
        mode="create"
        initial={{
          name: "",
          sku: "",
          hsn: "",
          kindId: kindOptions.length === 1 ? kindOptions[0].id : "",
          unitId: unitOptions.length === 1 ? unitOptions[0].id : "",
          taxRate: "0",
          salePrice: "0",
          costPrice: "0",
          reorderLevel: "0",
        }}
        initialCustom={{}}
        customFields={defs}
        kinds={kindOptions}
        units={unitOptions}
      />
    </div>
  );
}
