import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listFields } from "@/backend/modules/custom-fields/service";
import { listKinds, listUnits } from "@/backend/modules/item-setup/service";
import { ItemForm } from "@/frontend/features/items/ItemForm";
import { PageHeader } from "@/frontend/components/moppo/page-header";
import { toFieldDefs } from "@/frontend/features/custom-fields/defs";

export const metadata = { title: "Add item" };

export default async function NewItemPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const [fields, kinds, units] = await Promise.all([
    listFields(session.companyId, "ITEM"),
    listKinds(session.companyId),
    listUnits(session.companyId),
  ]);

  const defs = toFieldDefs(fields);

  const kindOptions = kinds.map((k) => ({ id: k.id, name: k.name }));
  const unitOptions = units.map((u) => ({ id: u.id, name: u.name, wholeNumbers: u.wholeNumbers }));

  return (
    <div className="space-y-6">
      <PageHeader title="Add item" caption="A new item in your catalogue." />
      <ItemForm
        canSetup={session.role !== "STAFF"}
        mode="create"
        initial={{
          name: "",
          sku: "",
          hsn: "",
          kindId: kindOptions.length === 1 ? kindOptions[0].id : "",
          unitId: unitOptions.length === 1 ? unitOptions[0].id : "",
          taxRate: "18",
          salePrice: "0",
          costPrice: session.role === "STAFF" ? null : "0",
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
