import type { ActivityVocabulary } from "./describe";

const doc = (noun: string, labels: Record<string, string>): ActivityVocabulary => ({ noun, labels, money: ["total", "rate", "unitPrice"], customLabels: {} });

export const INVOICE_VOCAB = doc("invoice", { buyerName: "Customer", buyerGstin: "GSTIN", invoiceDate: "Invoice date", dueDate: "Due date", total: "Total", note: "Note" });
export const BILL_VOCAB = doc("bill", { supplierName: "Supplier", supplierGstin: "GSTIN", billNo: "Bill number", billDate: "Bill date", dueDate: "Due date", total: "Total", note: "Note" });
export const ORDER_VOCAB = doc("order", { quantity: "Quantity" });
