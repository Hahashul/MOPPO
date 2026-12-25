import { describe, expect, it } from "vitest";
import { amountInWords, whatsappLink } from "./text";

describe("amountInWords", () => {
  it("writes rupees and paise in lakh and crore", () => {
    expect(amountInWords("0.00")).toBe("Rupees zero only");
    expect(amountInWords("0.50")).toBe("Rupees zero and fifty paise only");
    expect(amountInWords("5900.00")).toBe("Rupees five thousand nine hundred only");
    expect(amountInWords("100000.05")).toBe("Rupees one lakh and five paise only");
    expect(amountInWords("10000000")).toBe("Rupees one crore only");
    expect(amountInWords("1234567890.99")).toBe(
      "Rupees one hundred twenty three crore forty five lakh sixty seven thousand eight hundred ninety and ninety nine paise only"
    );
  });
});

describe("whatsappLink", () => {
  it("accepts an Indian mobile in its usual spellings", () => {
    for (const p of ["9876543210", "+91 98765 43210", "098765-43210", "919876543210"]) {
      expect(whatsappLink(p, "Hi there")).toBe("https://wa.me/919876543210?text=Hi%20there");
    }
  });
  it("refuses anything else", () => {
    for (const p of [null, "", "12345", "022 2658 1234", "5876543210", "98765 43210 / 91234 56789", "call 9876543210"]) {
      expect(whatsappLink(p, "Hi")).toBeNull();
    }
  });
});
