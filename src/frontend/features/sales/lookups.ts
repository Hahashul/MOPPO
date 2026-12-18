// The pickers' server searches and the two messages every invoice action shares.
import { searchCustomersAction, searchSellableItemsAction } from "@/backend/modules/sales/actions";

export async function searchCustomers(q: string) {
  const res = await searchCustomersAction({ q });
  return res.ok ? res.data : [];
}

export async function searchItems(q: string) {
  const res = await searchSellableItemsAction({ q });
  return res.ok ? res.data : [];
}

export const NOT_SAVED = "Couldn't save. Check your connection and try again.";

/** The service's own sentence, except for a dropped or busy connection. */
export const failMessage = (error: { code: string; message: string }) => (error.code === "RETRY" ? NOT_SAVED : error.message);
