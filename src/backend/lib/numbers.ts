/**
 * Number of decimal places a number was written with, read from its shortest
 * text form ("10.005" -> 3, "1e-7" -> 7). Float arithmetic such as v * 100 is
 * avoided: it misjudges large money values like 12345678901.23.
 */
export function decimalPlaces(v: number): number {
  const [mantissa, exponent] = String(v).toLowerCase().split("e");
  const fraction = mantissa.split(".")[1] ?? "";
  return Math.max(0, fraction.length - Number(exponent ?? 0));
}

export const atMostDecimals = (places: number) => (v: number) =>
  decimalPlaces(v) <= places;
