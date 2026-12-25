import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { ctxSchema } from "@/backend/lib/ctx";
import {
  adjustInput,
  decodeCursor,
  encodeCursor,
  entryOf,
  invalidFrom,
  keys,
  ledgerInput,
  listStockInput,
  openingInput,
  quantityProblem,
  refuse,
  runningBalances,
  signed,
  STOCK_ERROR_CODES,
  unitCostSchema,
} from "./schema";

const D = (v: string) => new Prisma.Decimal(v);
const uuid = "6f1c2f4e-8a3b-4c5d-9e6f-0a1b2c3d4e5f";

describe("quantity", () => {
  it.each(["5", "2.5", "0.001", ".5", "99999999999.999"])("accepts %s", (v) => {
    expect(quantityProblem(v)).toBeNull();
  });
  it.each([
    ["0x10", /plain number/],
    ["0b101", /plain number/],
    ["1e1", /plain number/],
    ["abc", /plain number/],
    ["", /plain number/],
    ["-5", /without a sign/],
    ["1.0004", /at most 3 decimals/],
    ["0", /above 0/],
    ["0.000", /above 0/],
    ["100000000000", /too large/],
  ])("refuses %s", (v, msg) => {
    expect(quantityProblem(v)).toMatch(msg);
  });
  it("is trimmed before the check", () => {
    const r = adjustInput.safeParse({ itemId: "i", direction: "IN", quantity: " 7 ", note: "count", requestId: uuid });
    expect(r.success && r.data.quantity).toBe("7");
  });
});

describe("signs", () => {
  it("in is positive, out is negative, exact decimals", () => {
    expect(signed("IN", "2.125").toString()).toBe("2.125");
    expect(signed("OUT", "2.125").toString()).toBe("-2.125");
  });
  it("sums without floats", () => {
    const total = ["0.1", "0.2", "-0.3"].reduce((s, v) => s.plus(D(v)), D("0"));
    expect(total.toString()).toBe("0");
    expect(0.1 + 0.2 - 0.3).not.toBe(0); // what a float would give
  });
});

describe("cost", () => {
  it.each(["0", "12.5", "12.34"])("accepts %s", (v) => expect(unitCostSchema.safeParse(v).success).toBe(true));
  it.each(["12.345", "-1", "1e1"])("refuses %s", (v) => expect(unitCostSchema.safeParse(v).success).toBe(false));
});

describe("keys", () => {
  it("follow refType:refId:lineIndex", () => {
    expect(keys.opening("item1")).toBe("OPENING:item1:0");
    expect(keys.adjust(uuid)).toBe(`ADJUST:${uuid}:0`);
    expect(keys.reversal("line1")).toBe("REVERSAL:line1:0");
  });
});

describe("ctx", () => {
  it("USER needs company and user", () => {
    expect(ctxSchema.safeParse({ companyId: "c", userId: "u", source: "USER" }).success).toBe(true);
    expect(ctxSchema.safeParse({ companyId: "c", source: "USER" }).success).toBe(false);
  });
  it("AGENT always acts for a named user (Q8)", () => {
    expect(ctxSchema.safeParse({ companyId: "c", userId: "u", source: "AGENT", agentId: "moppo" }).success).toBe(true);
    expect(ctxSchema.safeParse({ companyId: "c", source: "AGENT", agentId: "moppo" }).success).toBe(false);
    expect(ctxSchema.safeParse({ companyId: "c", userId: "u", source: "AGENT" }).success).toBe(false);
  });
});

describe("inputs", () => {
  it("a dry run doesn't need the note yet", () => {
    const r = adjustInput.safeParse({ itemId: "i", direction: "IN", quantity: "1", requestId: uuid, dryRun: true });
    expect(r.success && r.data.note).toBe("");
    expect(adjustInput.safeParse({ itemId: "i", direction: "IN", quantity: "1", note: "x", requestId: uuid, dryRun: true }).success).toBe(true);
  });
  it("adjust needs a note of 3+ characters and a UUID request id", () => {
    const base = { itemId: "i", direction: "OUT", quantity: "1", note: "damaged", requestId: uuid };
    expect(adjustInput.safeParse(base).success).toBe(true);
    expect(invalidFrom(adjustInput.safeParse({ ...base, note: "x" }).error!.issues)).toMatchObject({ code: "INVALID_INPUT", field: "note" });
    expect(invalidFrom(adjustInput.safeParse({ ...base, note: undefined }).error!.issues).field).toBe("note");
    expect(invalidFrom(adjustInput.safeParse({ ...base, note: "y".repeat(201), dryRun: true }).error!.issues).field).toBe("note");
    expect(invalidFrom(adjustInput.safeParse({ ...base, requestId: "1" }).error!.issues).field).toBe("requestId");
  });
  it("opening refuses the same item twice and more than 25 rows", () => {
    const dup = openingInput.safeParse({ rows: [{ itemId: "a", quantity: "1" }, { itemId: "a", quantity: "2" }] });
    expect(invalidFrom(dup.error!.issues).field).toBe("rows.1.itemId");
    const many = openingInput.safeParse({ rows: Array.from({ length: 26 }, (_, i) => ({ itemId: `i${i}`, quantity: "1" })) });
    expect(many.success).toBe(false);
  });
  it("list falls back to defaults on a mistyped URL", () => {
    expect(listStockInput.parse({ sort: "bogus", status: "x", stock: "?", page: "-3" })).toMatchObject({
      sort: "name_asc", status: "active", stock: "all", page: 1,
    });
  });
  it("ledger cursor round-trips and refuses junk", () => {
    const line = { createdAt: new Date("2026-12-05T10:11:12.345Z"), id: "cmabc123" };
    expect(decodeCursor(encodeCursor(line))).toEqual(line);
    expect(ledgerInput.safeParse({ itemId: "i", cursor: "nope" }).success).toBe(false);
  });
});

describe("ledger maths", () => {
  it("balance after each line, newest first", () => {
    // lines newest first: -5, +2, +10 ; on hand now 7
    expect(runningBalances(D("7"), [D("-5"), D("2"), D("10")]).map(String)).toEqual(["7", "12", "10"]);
  });
  it("names entries", () => {
    expect(entryOf({ refType: "OPENING", quantity: D("3") })).toBe("OPENING");
    expect(entryOf({ refType: "REVERSAL", quantity: D("-3") })).toBe("REVERSAL");
    expect(entryOf({ refType: "ADJUST", quantity: D("-1") })).toBe("REMOVED");
    expect(entryOf({ refType: "ADJUST", quantity: D("1") })).toBe("ADDED");
  });
});

describe("refusals", () => {
  it("every code has a plain one-sentence message", () => {
    const all = [
      refuse.invalid("Enter a quantity."),
      refuse.itemNotFound(),
      refuse.archived("Bulb"),
      refuse.notTracked("Bulb"),
      refuse.wholeNumber("Piece"),
      refuse.insufficient("Bulb", D("3"), "Piece", D("5")),
      refuse.tooLarge("Piece"),
      refuse.openingExists("Bulb"),
      refuse.notReversible(),
      refuse.changedSinceSeen(D("15"), D("13")),
      refuse.alreadyReversed(),
      refuse.keyReused(),
      refuse.noLocation(),
      refuse.retry(),
      refuse.busy(),
      refuse.forbidden("Only an owner or admin can enter opening stock."),
    ];
    expect(new Set(all.map((e) => e.code))).toEqual(new Set(STOCK_ERROR_CODES));
    for (const e of all) expect(e.message).toMatch(/^[A-Z0-9].*\.$/);
  });
  it("insufficient stock carries the numbers", () => {
    expect(refuse.insufficient("Bulb", D("3"), "pcs", D("5"))).toEqual({
      code: "INSUFFICIENT_STOCK",
      message: "Only 3 pcs in stock. Remove 3 or fewer.",
      details: { onHand: "3", unit: "pcs", requested: "5" },
    });
  });
  it("says out of stock at 0 on hand, with the same details", () => {
    expect(refuse.insufficient("QA Stock T06", D("0"), "Piece", D("1"))).toEqual({
      code: "INSUFFICIENT_STOCK",
      message: "QA Stock T06 is out of stock.",
      details: { onHand: "0", unit: "Piece", requested: "1" },
    });
  });
});
