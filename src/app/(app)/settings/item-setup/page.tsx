import { redirect } from "next/navigation";
import { getSession } from "@/backend/auth/session";
import { listKinds, listUnits } from "@/backend/modules/item-setup/service";
import { ItemSetup } from "@/frontend/features/item-setup/ItemSetup";

export const metadata = { title: "Item types and units" };

export default async function ItemSetupPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role === "STAFF") redirect("/dashboard");

  const kinds = await listKinds(session.companyId, { includeHidden: true });
  const units = await listUnits(session.companyId, { includeHidden: true });

  const kindRows = kinds.map((k) => ({
    id: k.id,
    name: k.name,
    tracksStock: k.tracksStock,
    canBuy: k.canBuy,
    canSell: k.canSell,
    canBeInBom: k.canBeInBom,
    canBeProduced: k.canBeProduced,
    isActive: k.isActive,
    createdAt: k.createdAt.toISOString(),
  }));

  const unitRows = units.map((u) => ({
    id: u.id,
    name: u.name,
    wholeNumbers: u.wholeNumbers,
    gstCode: u.gstCode,
    isActive: u.isActive,
    createdAt: u.createdAt.toISOString(),
  }));

  return <ItemSetup kinds={kindRows} units={unitRows} />;
}
