// CSV for report exports (contract section 6): UTF-8 with a byte-order mark, CRLF
// line ends, quotes only where needed, and a leading ' on text that Excel would
// read as a formula.

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;
const FORMULA_START = /^[=+\-@\t\r]/;

/** One cell: guarded against spreadsheet formulas, quoted when it holds a comma, semicolon, quote or line break. */
export function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) && !PLAIN_NUMBER.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const csvLine = (cells: string[]) => `${cells.map(csvCell).join(",")}\r\n`;

/** The file as text chunks, BOM first, one line at a time so memory stays flat. */
export async function* csvStream(rows: AsyncIterable<string[]>): AsyncGenerator<string> {
  yield "\uFEFF";
  for await (const row of rows) yield csvLine(row);
}
