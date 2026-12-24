import { describe, expect, it } from "vitest";
import { statementInput } from "@/backend/modules/reports/schema";
import { saveDraftInput } from "@/backend/modules/sales/schema";
import { isoDate } from "./date";

describe("isoDate", () => {
  it("accepts real days and refuses impossible ones without throwing", () => {
    expect(isoDate("2028-02-29")).toBe(true);
    for (const bad of ["2026-13-01", "2026-00-10", "2026-01-32", "2026-02-31", "2026-1-1", "1999-12-31", "2101-01-01", ""]) expect(isoDate(bad)).toBe(false);
  });
  it("month 13 is a field error in the report and invoice inputs", () => {
    expect(statementInput.safeParse({ contactId: "c", from: "2026-13-01" }).error?.issues[0]).toMatchObject({ path: ["from"] });
    expect(saveDraftInput.safeParse({ invoiceDate: "2026-13-01", lines: [], dryRun: true }).error?.issues[0]).toMatchObject({ path: ["invoiceDate"] });
  });
});
