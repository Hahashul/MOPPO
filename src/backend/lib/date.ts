/** A real calendar day written YYYY-MM-DD, from 2000 to 2100. */
export function isoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < "2000-01-01" || v > "2100-12-31") return false;
  const ms = Date.parse(`${v}T00:00:00.000Z`);
  // Month 13 doesn't parse (toISOString would throw); 31 February rolls over, so it must print back the same.
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v;
}
