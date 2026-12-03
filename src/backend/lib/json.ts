// Key order must not decide whether an update changed anything.
export function sortedJson(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortedJson);
  if (v && typeof v === "object") {
    const obj = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((k) => [k, sortedJson(obj[k])])
    );
  }
  return v;
}

export function sameJson(a: unknown, b: unknown) {
  return JSON.stringify(sortedJson(a)) === JSON.stringify(sortedJson(b));
}
