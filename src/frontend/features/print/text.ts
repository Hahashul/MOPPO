// Words and links for printed papers. Amounts arrive worked out; nothing is calculated here.
const ONES = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** A whole number in Indian words: crore, lakh, thousand, hundred. */
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], ONES[n % 10]].filter(Boolean).join(" ");
  for (const [size, name] of [[10_000_000, "crore"], [100_000, "lakh"], [1000, "thousand"], [100, "hundred"]] as const) {
    if (n >= size) return [words(Math.floor(n / size)), name, words(n % size)].filter(Boolean).join(" ");
  }
  return "";
}

/** "5900.50" as "Rupees five thousand nine hundred and fifty paise only". */
export function amountInWords(amount: string): string {
  const [rupees, paise = ""] = amount.replace("-", "").split(".");
  const p = Number(paise.padEnd(2, "0").slice(0, 2));
  return `Rupees ${words(Number(rupees)) || "zero"}${p ? ` and ${words(p)} paise` : ""} only`;
}

/** The wa.me link for an Indian mobile number; null when it isn't one. */
export function whatsappLink(phone: string | null | undefined, text: string): string | null {
  const typed = (phone ?? "").trim();
  if (!/^\+?[\d\s()-]+$/.test(typed)) return null;
  const digits = typed.replace(/\D/g, "");
  const mobile = /^(?:91|0)?([6-9]\d{9})$/.exec(digits)?.[1];
  return mobile ? `https://wa.me/91${mobile}?text=${encodeURIComponent(text)}` : null;
}
