// The contact pickers' server searches; the two messages come from the sales lookups.
import { searchSuppliersAction } from "@/backend/modules/purchases/actions";
import { searchCustomers } from "@/frontend/features/sales/lookups";

export { failMessage, NOT_SAVED, searchCustomers } from "@/frontend/features/sales/lookups";

export async function searchSuppliers(q: string) {
  const res = await searchSuppliersAction({ q });
  return res.ok ? res.data : [];
}

export const searchContacts = { RECEIVED: searchCustomers, PAID: searchSuppliers } as const;
