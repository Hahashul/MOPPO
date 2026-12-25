// What goes on a printed paper, as plain text: one shape for every kind of document.
import type { ChallanView } from "@/backend/modules/challans/schema";
import type { NoteView, SupplierReturnView } from "@/backend/modules/notes/schema";
import type { OrderView } from "@/backend/modules/purchase-orders/schema";
import type { QuotationView } from "@/backend/modules/quotations/schema";
import type { SaleView } from "@/backend/modules/sales/schema";
import { formatMoney } from "@/frontend/features/items/format";
import { formatDay } from "@/frontend/features/stock/format";
import { amountInWords, whatsappLink } from "./text";
import { PURPOSE_LABEL } from "@/frontend/features/challans/labels";

export type Row = { label: string; value: string };
export type Party = { heading: string; name?: string; lines: string[] };

export type Paper = {
  title: string;
  number: string;
  back: { href: string; label: string };
  cancelled: boolean;
  seller: { name: string; lines: string[]; footer: string | null };
  /** Under the title on the right: number, date and so on. */
  facts: string[];
  /** Copy names to tick; empty: a single unnamed paper. */
  copies: string[];
  parties: Party[];
  notes: string[];
  columns: { label: string; right?: boolean }[];
  rows: string[][];
  words: string;
  totals: Row[];
  money: Row[];
  asOf?: string;
  bank: string[];
  /** Under the signature block: note, reason. */
  after: string[];
  whatsapp: string | null;
};

const some = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean) as string[];
const state = (name: string | null, code: string | null) => (name ? (code ? `${name} (${code})` : name) : "");

const seller = (s: Omit<NoteView["seller"], "footer"> & { footer?: string | null }) => ({
  name: s.name,
  lines: some(
    s.gstin && `GSTIN ${s.gstin}`,
    some(s.addressLine, some(s.city, s.pincode).join(" "), s.stateName).join(", "),
    s.phone && `Phone ${s.phone}`,
    s.email
  ),
  footer: s.footer ?? null,
});

type TaxKey = "cgst" | "sgst" | "igst";
const taxColsOf = (supply: SaleView["supplyType"]): TaxKey[] => (supply === "NONE" ? [] : supply === "INTER" ? ["igst"] : ["cgst", "sgst"]);

function columnsOf(taxCols: TaxKey[], rate: boolean) {
  return [
    { label: "#" }, { label: "Item" }, { label: "HSN" }, { label: "Qty", right: true },
    ...(rate ? [{ label: "Rate", right: true }] : []),
    { label: "Taxable", right: true },
    ...(taxCols.length ? [{ label: "GST %", right: true }] : []),
    ...taxCols.map((c) => ({ label: c.toUpperCase(), right: true })),
    { label: "Amount", right: true },
  ];
}

const totalsOf = (t: Record<"subtotal" | "total" | TaxKey, string>, taxCols: TaxKey[], roundOff?: string): Row[] => [
  { label: "Subtotal", value: formatMoney(t.subtotal) },
  ...taxCols.map((c) => ({ label: c.toUpperCase(), value: formatMoney(t[c]) })),
  ...(roundOff && Number(roundOff) !== 0 ? [{ label: "Round-off", value: formatMoney(roundOff) }] : []),
  { label: "Total", value: formatMoney(t.total) },
];

const INVOICE_COPIES = ["Original for recipient", "Duplicate for transporter", "Triplicate for supplier"];
const SERVICE_COPIES = ["Original for recipient", "Duplicate for supplier"];

export function invoicePaper(sale: SaleView, today: string): Paper {
  const b = sale.buyer;
  const number = sale.number ?? "Draft";
  const title = sale.billOfSupply ? "Bill of supply" : "Tax invoice";
  const cancelled = sale.status === "CANCELLED";
  const taxCols = taxColsOf(sale.supplyType);
  const due = Number(sale.due) > 0;

  const money: Row[] = cancelled
    ? []
    : !due && Number(sale.credited) === 0
      ? [{ label: "Paid", value: formatMoney(sale.paid) }]
      : [
          { label: "Received", amount: sale.paid },
          { label: "Credited", amount: sale.credited },
          { label: "Amount due", amount: sale.due },
        ]
          .filter((r) => Number(r.amount) > 0)
          .map((r) => ({ label: r.label, value: formatMoney(r.amount) }));

  const owed = due ? `due ${formatMoney(sale.due)} by ${formatDay(sale.dueDay)}.` : "paid. Thank you.";
  const d = sale.deliveryAddress;

  return {
    title,
    number,
    back: { href: `/sales/${sale.id}`, label: "Back to invoice" },
    cancelled,
    seller: seller(sale.seller),
    facts: some(
      sale.billOfSupplyStatement,
      `No. ${number}`,
      `Date ${formatDay(sale.invoiceDate)}`,
      `Due date ${formatDay(sale.dueDay)}`,
      ewayFact(sale.ewayBill),
      sale.amended && `Amended on ${formatDay(sale.amended.at)}`
    ),
    copies: sale.lines.some((l) => l.tracksStock) ? INVOICE_COPIES : SERVICE_COPIES,
    parties: [
      {
        heading: "Bill to",
        name: b.name,
        lines: some(
          b.address ? some(b.address.line1, some(b.address.city, b.address.pincode).join(" "), b.address.state).join(", ") : "Address not saved on this invoice",
          b.phone && `Phone ${b.phone}`,
          b.gstin && `GSTIN ${b.gstin}`,
          b.stateName && `State: ${state(b.stateName, b.stateCode)}`
        ),
      },
      ...(d ? [{ heading: "Deliver to", lines: some(d.line1, some(d.city, d.pincode).join(" "), d.state) }] : []),
    ],
    notes: some(b.stateName && `Place of supply: ${state(b.stateName, b.stateCode)}`, `Reverse charge: ${sale.reverseCharge ? "Yes" : "No"}`),
    columns: columnsOf(taxCols, true),
    rows: sale.lines.map((l) => [
      String(l.lineNo), l.itemName, l.hsn ?? "", `${l.quantity} ${l.unitName}`, formatMoney(l.unitPrice), formatMoney(l.taxableAmount),
      ...(taxCols.length ? [l.taxRate] : []),
      ...taxCols.map((c) => formatMoney(l[c])),
      formatMoney(l.lineTotal),
    ]),
    words: amountInWords(sale.totals.total),
    totals: totalsOf(sale.totals, taxCols),
    money,
    asOf: money.length ? `As of ${formatDay(today)}` : undefined,
    bank: sale.bank ? some(sale.bank.bankName ?? sale.bank.name, sale.bank.accountNumber && `Account number ${sale.bank.accountNumber}`, sale.bank.ifsc && `IFSC ${sale.bank.ifsc}`) : [],
    after: some(sale.note && `Note: ${sale.note}`, cancelled && sale.cancelReason && `Cancelled: ${sale.cancelReason}`),
    whatsapp: cancelled
      ? null
      : whatsappLink(
          b.contactPhone,
          `Hello ${b.name}, invoice ${number} dated ${formatDay(sale.invoiceDate)} from ${sale.seller.name}. Total ${formatMoney(sale.totals.total)}, ${owed}`
        ),
  };
}

export function quotationPaper(q: QuotationView): Paper {
  const b = q.buyer;
  const a = b.address;
  const taxCols = taxColsOf(q.supplyType);
  const until = q.validUntil ? `, valid until ${formatDay(q.validUntil)}` : "";

  return {
    title: "Quotation, not a tax invoice",
    number: q.number,
    back: { href: `/quotations/${q.id}`, label: "Back to quotation" },
    cancelled: false,
    seller: seller(q.seller),
    facts: some(`No. ${q.number}`, `Date ${formatDay(q.quoteDate)}`, q.validUntil && `Valid until ${formatDay(q.validUntil)}`),
    copies: [],
    parties: [
      {
        heading: "To",
        name: b.name,
        lines: some(
          a && some(a.line1, some(a.city, a.pincode).join(" "), a.state).join(", "),
          b.contactPhone && `Phone ${b.contactPhone}`,
          b.gstin && `GSTIN ${b.gstin}`,
          b.stateName && `State: ${state(b.stateName, b.stateCode)}`
        ),
      },
    ],
    notes: [],
    columns: columnsOf(taxCols, true),
    rows: q.lines.map((l) => [
      String(l.lineNo), l.itemName, l.hsn ?? "", `${l.quantity} ${l.unitName}`, formatMoney(l.unitPrice), formatMoney(l.taxableAmount),
      ...(taxCols.length ? [l.taxRate] : []),
      ...taxCols.map((c) => formatMoney(l[c])),
      formatMoney(l.lineTotal),
    ]),
    words: amountInWords(q.totals.total),
    totals: totalsOf(q.totals, taxCols),
    money: [],
    bank: [],
    after: some(q.note && `Note: ${q.note}`),
    whatsapp: whatsappLink(b.contactPhone, `Hello ${b.name}, quotation ${q.number} dated ${formatDay(q.quoteDate)} from ${q.seller.name}. Total ${formatMoney(q.totals.total)}${until}.`),
  };
}

export function orderPaper(o: OrderView): Paper {
  const s = o.supplier;
  const taxCols = taxColsOf(o.supplyType);
  const discounted = o.lines.some((l) => Number(l.discountPercent) !== 0);
  const columns = columnsOf(taxCols, true);
  if (discounted) columns.splice(5, 0, { label: "Disc %", right: true });
  const expected = o.expectedDate ? `, needed by ${formatDay(o.expectedDate)}` : "";

  return {
    title: "Purchase order",
    number: o.number,
    back: { href: `/purchase-orders/${o.id}`, label: "Back to order" },
    cancelled: o.status === "CANCELLED",
    seller: seller({ ...o.company, stateName: null, stateCode: null, registration: null }),
    facts: some(`No. ${o.number}`, `Date ${formatDay(o.orderDate)}`, o.expectedDate && `Expected by ${formatDay(o.expectedDate)}`),
    copies: [],
    parties: [{ heading: "To", name: s.name, lines: some(s.phone && `Phone ${s.phone}`, s.gstin && `GSTIN ${s.gstin}`) }],
    notes: [],
    columns,
    rows: o.lines.map((l) => [
      String(l.lineNo), l.itemName, l.hsn ?? "", `${l.quantity} ${l.unitName}`, formatMoney(l.rate),
      ...(discounted ? [l.discountPercent] : []),
      formatMoney(l.taxableAmount),
      ...(taxCols.length ? [l.taxRate] : []),
      ...taxCols.map((c) => formatMoney(l[c])),
      formatMoney(l.lineTotal),
    ]),
    words: amountInWords(o.totals.total),
    totals: totalsOf(o.totals, taxCols, o.totals.roundOff),
    money: [],
    bank: [],
    after: some(o.note && `Note: ${o.note}`),
    whatsapp:
      o.status === "CANCELLED"
        ? null
        : whatsappLink(s.phone, `Hello ${s.name}, purchase order ${o.number} dated ${formatDay(o.orderDate)} from ${o.company.name}. Total ${formatMoney(o.totals.total)}${expected}.`),
  };
}

const CHALLAN_COPIES = ["Original for consignee", "Duplicate for transporter", "Triplicate for consigner"];
const ewayFact = (e: { number: string | null; date: string | null }) => e.number && `E-way bill ${e.number}${e.date ? ` dated ${formatDay(e.date)}` : ""}`;

export function challanPaper(c: ChallanView, prices: boolean): Paper {
  const b = c.buyer;
  const a = b.address;
  const taxCols = taxColsOf(c.supplyType);
  const columns = columnsOf(taxCols, true);
  const rows = c.lines.map((l) => [
    String(l.lineNo), l.itemName, l.hsn ?? "", `${l.quantity} ${l.unitName}`, formatMoney(l.unitPrice), formatMoney(l.taxableAmount),
    ...(taxCols.length ? [l.taxRate] : []),
    ...taxCols.map((t) => formatMoney(l[t])),
    formatMoney(l.lineTotal),
  ]);

  return {
    title: "Delivery challan",
    number: c.number,
    back: { href: `/challans/${c.id}`, label: "Back to challan" },
    cancelled: c.status === "CANCELLED",
    seller: seller(c.seller),
    facts: some(
      `No. ${c.number}`,
      `Date ${formatDay(c.challanDate)}`,
      `Purpose: ${PURPOSE_LABEL[c.purpose]}`,
      c.vehicle && `Vehicle ${c.vehicle}`,
      c.transporter && `Transporter: ${c.transporter}`,
      ewayFact(c.ewayBill)
    ),
    copies: CHALLAN_COPIES,
    parties: [
      {
        heading: "To",
        name: b.name,
        lines: some(
          a && some(a.line1, some(a.city, a.pincode).join(" "), a.state).join(", "),
          b.contactPhone && `Phone ${b.contactPhone}`,
          b.gstin && `GSTIN ${b.gstin}`,
          b.stateName && `State: ${state(b.stateName, b.stateCode)}`
        ),
      },
    ],
    notes: some(b.stateName && `Place of supply: ${state(b.stateName, b.stateCode)}`, "Not a tax invoice."),
    // Without prices: number, item, HSN and quantity only.
    columns: prices ? columns : columns.slice(0, 4),
    rows: prices ? rows : rows.map((r) => r.slice(0, 4)),
    words: prices ? amountInWords(c.totals.total) : "",
    totals: prices ? totalsOf(c.totals, taxCols) : [],
    money: [],
    bank: [],
    after: some(c.note && `Note: ${c.note}`),
    whatsapp: null,
  };
}

type NoteOptions = {
  title: string;
  back: Paper["back"];
  /** What it corrects: "Against invoice … dated …". */
  against: string;
  /** A request to the other side, under the reason. */
  ask?: string;
};

/** A credit or debit note, or a supplier return. */
export function notePaper(note: NoteView | SupplierReturnView, { title, back, against, ask }: NoteOptions): Paper {
  const p = note.party;
  const cancelled = note.status === "CANCELLED";
  const taxCols = taxColsOf(note.supplyType);
  // Only a note to a customer has a place of supply, and is sent on WhatsApp.
  const kind = "kind" in note ? note.kind : null;
  const a = p.address;

  return {
    title,
    number: note.number,
    back,
    cancelled,
    seller: seller(note.seller),
    facts: some(`No. ${note.number}`, `Date ${formatDay(note.date)}`, against, "ewayBill" in note && ewayFact(note.ewayBill)),
    copies: [],
    parties: [
      {
        heading: "To",
        name: p.name,
        lines: some(
          some(a?.addressLine, some(a?.city, a?.pincode).join(" "), a?.state).join(", "),
          p.phone && `Phone ${p.phone}`,
          p.gstin && `GSTIN ${p.gstin}`,
          p.stateName && `State: ${state(p.stateName, p.stateCode)}`
        ),
      },
    ],
    notes: kind ? some(p.stateName && `Place of supply: ${state(p.stateName, p.stateCode)}`, "Reverse charge: No") : [],
    columns: columnsOf(taxCols, false),
    rows: note.lines.map((l) => [
      String(l.lineNo), l.itemName, l.hsn ?? "", l.condition === "NO_GOODS" ? "—" : `${l.quantity} ${l.unitName}`, formatMoney(l.taxableAmount),
      ...(taxCols.length ? [l.taxRate] : []),
      ...taxCols.map((c) => formatMoney(l[c])),
      formatMoney(l.total),
    ]),
    words: amountInWords(note.totals.total),
    totals: totalsOf(note.totals, taxCols, "roundOff" in note.totals ? note.totals.roundOff : undefined),
    money: [],
    bank: [],
    after: some(`Reason: ${note.reason}`, ask),
    whatsapp:
      cancelled || !kind
        ? null
        : whatsappLink(
            p.phone,
            `Hello ${p.name}, ${title.toLowerCase()} ${note.number} dated ${formatDay(note.date)} for ${formatMoney(note.totals.total)}, ${against.replace("Against", "against").replace(/ dated .*/, "")}.`
          ),
  };
}
