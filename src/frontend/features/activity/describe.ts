import type { RecordActivity } from "@/backend/database/audit";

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
  if (vocab.money?.includes(key)) {
    const n = Number(s);
    if (!Number.isFinite(n)) return s;
    const decimals = Number.isInteger(n) ? 0 : 2;
    return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`;
  }
  return (vocab.values?.[key]?.[s] ?? s) + (vocab.suffix?.[key] ?? "");
}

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

/** Plain-language lines for one audit row, e.g. "Credit limit changed from ₹5,000 to ₹6,832". */
export function describeActivity(entry: RecordActivity, vocab: ActivityVocabulary): string[] {
  const noun = vocab.noun.charAt(0).toUpperCase() + vocab.noun.slice(1);
  if (entry.action === "CREATE") return [`${noun} created`];
  if (entry.action === "ARCHIVE") return [`${noun} archived`];
  if (entry.action === "ACTIVATE") return [`${noun} restored`];
  if (entry.action === "DELETE") return [`${noun} deleted`];

  const before = flatten(entry.oldValue as Snapshot | null);
  const after = flatten(entry.newValue as Snapshot | null);
  const lines: string[] = [];
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const custom = key.startsWith("customFields.") ? key.slice("customFields.".length) : null;
    const label = custom ? vocab.customLabels[custom] : vocab.labels[key];
    if (!label) continue;
    const from = show(before[key], key, vocab);
    const to = show(after[key], key, vocab);
    if (from !== to) lines.push(change(label, from, to));
  }
  return lines.length > 0 ? lines : [`${noun} updated`];
}
