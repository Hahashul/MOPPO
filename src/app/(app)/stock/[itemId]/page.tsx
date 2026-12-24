import { notFound, redirect } from "next/navigation";
import { getItemLedgerAction } from "@/backend/modules/stock/actions";
import { StockLedger } from "@/frontend/features/stock/StockLedger";

type Props = {
  params: Promise<{ itemId: string }>;
  searchParams: Promise<{ cursor?: string; dir?: string }>;
};

export const metadata = { title: "Stock history" };

export default async function StockLedgerPage({ params, searchParams }: Props) {
  const { itemId } = await params;
  const { cursor, dir } = await searchParams;

  const res = await getItemLedgerAction({ itemId, cursor, direction: dir === "newer" ? "newer" : "older" });
  if (!res.ok) {
    // An out-of-date page link: start again at the newest lines.
    if (cursor && res.error.code === "INVALID_INPUT") redirect(`/stock/${itemId}`);
    if (res.error.code === "NOT_FOUND" || res.error.code === "INVALID_INPUT") notFound();
    throw new Error(res.error.message);
  }

  return <StockLedger ledger={res.data} />;
}
