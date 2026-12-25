import { dayBookAction, moneyOverviewAction } from "@/backend/modules/money/actions";
import { CashBankPage } from "@/frontend/features/money/CashBankPage";
import { indiaToday } from "@/frontend/features/stock/format";
import { managerOnly } from "../purchases/manager-only";

export const metadata = { title: "Cash and bank" };

export default async function Page({ searchParams }: { searchParams: Promise<{ account?: string; from?: string; to?: string; page?: string; cancelled?: string }> }) {
  await managerOnly();
  const sp = await searchParams;
  const overview = await moneyOverviewAction();
  if (!overview.ok) throw new Error(overview.error.message);
  const { accounts } = overview.data;
  const chosen = accounts.find((a) => a.id === sp.account) ?? accounts.find((a) => a.isActive && a.kind === "CASH") ?? accounts[0];
  // This month at first; a date cleared by hand stays empty.
  const today = indiaToday();
  const from = sp.from ?? `${today.slice(0, 7)}-01`;
  const to = sp.to ?? today;
  const cancelled = sp.cancelled === "1";
  const book = chosen ? await dayBookAction({ accountId: chosen.id, from: from || undefined, to: to || undefined, page: Number(sp.page) || 1, includeCancelled: cancelled }) : null;
  if (book && !book.ok) throw new Error(book.error.message);
  return <CashBankPage overview={overview.data} accountId={chosen?.id ?? ""} book={book ? book.data : null} from={from} to={to} cancelled={cancelled} />;
}
