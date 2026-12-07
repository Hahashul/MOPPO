// The pickers' server searches and the two messages every bill action shares.
import { searchPurchaseItemsAction, searchSuppliersAction } from "@/backend/modules/purchases/actions";

export async function searchSuppliers(q: string) {
  const res = await searchSuppliersAction({ q });
  return res.ok ? res.data : [];
}

export async function searchItems(q: string) {
  const res = await searchPurchaseItemsAction({ q });
  return res.ok ? res.data : [];
}

export const NOT_SAVED = "Couldn't save. Check your connection and try again.";

/** The service's own sentence, except for a dropped or busy connection. */
export const failMessage = (error: { code: string; message: string }) => (error.code === "RETRY" ? NOT_SAVED : error.message);
