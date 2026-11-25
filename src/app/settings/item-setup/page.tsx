import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listKinds, listUnits } from "@/backend/modules/item-setup/service";
import { ItemSetup } from "@/frontend/features/item-setup/ItemSetup";
import { PageHeader } from "@/frontend/components/ui/moppo/page-header";

export default async function ItemSetupPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");

  const kinds = await listKinds(session.companyId);
  const units = await listUnits(session.companyId);

  const kindRows = kinds.map((k) => ({
    id: k.id,
    name: k.name,
    tracksStock: k.tracksStock,
    canBuy: k.canBuy,
    canSell: k.canSell,
    canBeInBom: k.canBeInBom,
    isActive: k.isActive,
  }));

  const unitRows = units.map((u) => ({
    id: u.id,
    name: u.name,
    isActive: u.isActive,
  }));

  return (
    <div className="space-y-6 max-w-[1000px]">
      <PageHeader
        title="Item types and units"
        caption="Item types control what you can buy, sell, keep on the shelf and assemble. Units are how you measure them — pieces, boxes, metres. Renaming a unit updates every item that uses it."
      />
      <ItemSetup kinds={kindRows} units={unitRows} />
    </div>
  );
}