import type { RecordActivity } from "@/backend/database/audit";
import { formatDay } from "@/frontend/features/stock/format";

export type ActivityVocabulary = {
  noun: string;
  /** Snapshot key → label. Keys not listed here are not shown. */
  labels: Record<string, string>;
  money?: string[];
  /** Snapshot key → stored value → display text (e.g. type codes, ids to names). */
  values?: Record<string, Record<string, string>>;
  suffix?: Record<string, string>;
  /** Custom field key → label. */
  customLabels: Record<string, string>;
};

type Snapshot = Record<string, unknown>;

function show(v: unknown, key: string, vocab: ActivityVocabulary): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return formatDay(s);
  if (vocab.money?.includes(key)) {
    const n = Number(s);
    if (!Number.isFinite(n)) return s;
    const decimals = Number.isInteger(n) ? 0 : 2;
    return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`;
  }
  // Stored quantities carry their decimals: "12.000" reads as 12.
  if (key === "quantity") return qty(s);
  return (vocab.values?.[key]?.[s] ?? s) + (vocab.suffix?.[key] ?? "");
}

const qty = (v: string) => (v.includes(".") ? v.replace(/\.?0+$/, "") : v);

function change(label: string, from: string | null, to: string | null) {
  if (from === null) return `${label} set to ${to}`;
  if (to === null) return `${label} cleared (was ${from})`;
  return `${label} changed from ${from} to ${to}`;
}

/** Flattens nested objects (address, custom fields) so each leaf compares on its own. */
function flatten(s: Snapshot | null): Snapshot {
  const out: Snapshot = {};
  for (const [k, v] of Object.entries(s ?? {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [ik, iv] of Object.entries(v as Snapshot)) out[`${k}.${ik}`] = iv;
    } else out[k] = v;
  }
  return out;
}

type Line = Snapshot & { lineNo: number; itemName: string };
const LINE_FIELDS = [["quantity", "quantity"], ["unitPrice", "rate"], ["rate", "rate"], ["discountPercent", "discount %"], ["taxRate", "GST %"]] as const;

/** What changed on a document's lines, matched by line number. Nothing when either side has no lines. */
function lineChanges(before: unknown, after: unknown, vocab: ActivityVocabulary): string[] {
  if (!Array.isArray(before) || !Array.isArray(after)) return [];
  const old = new Map((before as Line[]).map((l) => [l.lineNo, l]));
  const now = new Map((after as Line[]).map((l) => [l.lineNo, l]));
  return [...new Set([...old.keys(), ...now.keys()])].flatMap((no) => {
    const a = old.get(no);
    const b = now.get(no);
    if (!b) return [`Removed ${a!.itemName}`];
    if (!a) {
      const parts = LINE_FIELDS.slice(0, 3).flatMap(([k, label]) => (show(b[k], k, vocab) === null ? [] : [`${label} ${show(b[k], k, vocab)}`]));
      return [`Added ${b.itemName}: ${parts.join(", ")}`];
    }
    if (a.itemName !== b.itemName) return [`Line ${no}: ${a.itemName} replaced by ${b.itemName}`];
    const parts = LINE_FIELDS.flatMap(([k, label]) => {
      const [from, to] = [show(a[k], k, vocab), show(b[k], k, vocab)];
      return from === to ? [] : [`${label} ${from ?? "none"} to ${to ?? "none"}`];
    });
    return parts.length ? [`${b.itemName}: ${parts.join(", ")}`] : [];
  });
}

/** Plain-language lines for one audit row, e.g. "Credit limit changed from ₹5,000 to ₹6,832". */
export function describeActivity(entry: RecordActivity, vocab: ActivityVocabulary): string[] {
  const noun = vocab.noun.charAt(0).toUpperCase() + vocab.noun.slice(1);
  if (entry.action === "CREATE") return [`${noun} created`];
  if (entry.action === "ARCHIVE") return [`${noun} archived`];
  if (entry.action === "ACTIVATE") return [`${noun} restored`];
  if (entry.action === "DELETE") return [`${noun} deleted`];

  const before = flatten(entry.oldValue as Snapshot | null);
  const after = flatten(entry.newValue as Snapshot | null);
  const reason = typeof after.reason === "string" ? after.reason.replace(/\.+$/, "") : "";
  // An issue or cancel snapshot holds only part of the document: comparing it would call the rest cleared.
  if (entry.action === "ISSUE" || entry.action === "RECEIVE") return [`${noun} ${entry.action === "ISSUE" ? "issued" : "received"}${after.number ? ` as ${after.number}` : ""}`];
  if (entry.action === "CANCEL") return [`${noun} cancelled${reason && `: ${reason}`}`];
  if (entry.action === "DISCARD") return ["Draft cancelled"];
  const lines: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const custom = key.startsWith("customFields.") ? key.slice("customFields.".length) : null;
    const label = custom ? vocab.customLabels[custom] : vocab.labels[key];
    if (!label) continue;
    const from = show(before[key], key, vocab);
    const to = show(after[key], key, vocab);
    if (from !== to) lines.push(change(label, from, to));
  }
  lines.push(...lineChanges(before.lines, after.lines, vocab));
  if (entry.action === "AMEND") return [`${noun} amended`, ...lines, ...(reason ? [`Reason: ${reason}`] : [])];
  return lines.length > 0 ? lines : [`${noun} updated`];
}
