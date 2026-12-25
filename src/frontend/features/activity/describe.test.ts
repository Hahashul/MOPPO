import { describe, expect, it } from "vitest";
import type { RecordActivity } from "@/backend/database/audit";
import { describeActivity } from "./describe";
import { BILL_VOCAB, INVOICE_VOCAB, ORDER_VOCAB } from "./documents";

const entry = (action: string, oldValue: unknown, newValue: unknown) => ({ action, oldValue, newValue }) as unknown as RecordActivity;
const line = (lineNo: number, itemName: string, quantity: string, more: object = {}) => ({ lineNo, itemName, quantity, ...more });

describe("document history", () => {
  it("compares invoice lines by line number", () => {
    const before = { total: "850.00", lines: [line(1, "LED driver", "10.000", { unitPrice: "85.00" }), line(2, "Wire", "1.000")] };
    const after = { total: "960.00", lines: [line(1, "LED driver", "12.000", { unitPrice: "80.00" }), line(3, "Lens", "4.000", { unitPrice: "10.00" })] };
    expect(describeActivity(entry("AMEND", before, { ...after, reason: "Rate agreed." }), INVOICE_VOCAB)).toEqual([
      "Invoice amended",
      "Total changed from ₹850 to ₹960",
      "LED driver: quantity 10 to 12, rate ₹85 to ₹80",
      "Removed Wire",
      "Added Lens: quantity 4, rate ₹10",
      "Reason: Rate agreed",
    ]);
  });

  it("says why a bill was cancelled, without calling every field cleared", () => {
    expect(describeActivity(entry("CANCEL", { total: "10.00", lines: [] }, { status: "CANCELLED", reason: "Entered twice" }), BILL_VOCAB)).toEqual(["Bill cancelled: Entered twice"]);
  });

  it("names the number on issue and a replaced item", () => {
    expect(describeActivity(entry("ISSUE", { status: "DRAFT" }, { number: "INV/1" }), INVOICE_VOCAB)).toEqual(["Invoice issued as INV/1"]);
    expect(describeActivity(entry("UPDATE", { lines: [line(1, "Old", "1")] }, { lines: [line(1, "New", "1")] }), BILL_VOCAB)).toEqual(["Line 1: Old replaced by New"]);
  });

  it("skips lines older order history does not have", () => {
    expect(describeActivity(entry("UPDATE", { quantity: "10.000" }, { quantity: "12.000" }), ORDER_VOCAB)).toEqual(["Quantity changed from 10 to 12"]);
  });
});
