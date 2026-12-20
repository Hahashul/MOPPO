// Kept out of the client file so server pages can read it.
export const STOCK_TABS = [
  { value: "valuation", label: "Valuation", report: "stock-valuation" },
  { value: "movement", label: "Movement", report: "stock-movement" },
  { value: "low", label: "Low stock", report: "low-stock" },
] as const;
