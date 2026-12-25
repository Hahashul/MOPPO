import { describe, expect, it } from "vitest";
import { invalidFrom } from "./schema";
import { isProfileComplete, updateCompanyInput } from "./schema";

const GSTIN = "27AAAAA0000A1Z5"; // made-up, valid format, Maharashtra
const base = {
  name: "QA Traders",
  gstRegistration: "REGULAR",
  stateCode: "27",
  gstin: GSTIN,
  updatedAt: "2026-12-06T10:00:00.000Z",
};
const problem = (over: object) => {
  const r = updateCompanyInput.safeParse({ ...base, ...over });
  return r.success ? null : invalidFrom(r.error.issues);
};

describe("company input", () => {
  it("accepts a complete profile and trims and uppercases the GSTIN", () => {
    const r = updateCompanyInput.safeParse({ ...base, gstin: " 27aaaaa0000a1z5 ", city: " Surat " });
    expect(r.success && r.data.gstin).toBe(GSTIN);
    expect(r.success && r.data.city).toBe("Surat");
    expect(r.success && r.data.dryRun).toBe(false);
  });

  it.each([
    [{ name: "  " }, "name", "Enter your business name."],
    [{ name: "x".repeat(121) }, "name", "Use 120 characters or fewer."],
    [{ gstRegistration: undefined }, "gstRegistration", "Choose a registration type."],
    [{ gstRegistration: "OTHER" }, "gstRegistration", "Choose a registration type."],
    [{ stateCode: "" }, "stateCode", "Choose a state."],
    [{ stateCode: "25" }, "stateCode", "Choose a state."],
    [{ gstin: "" }, "gstin", "Enter your GSTIN."],
    [{ gstin: "27AAAAA0000A1Z" }, "gstin", "This isn't a valid GSTIN. It has 15 characters, like 27ABCDE1234F1Z5."],
    [{ stateCode: "24" }, "gstin", "This GSTIN is from Maharashtra (27), but the state is Gujarat (24)."],
    [{ pincode: "3950" }, "pincode", "Pincode is 6 digits."],
    [{ email: "nobody" }, "email", "Enter a valid email address."],
    [{ phone: "call me" }, "phone", "Use digits, spaces, +, - and brackets, up to 20 characters."],
    [{ phone: "9".repeat(21) }, "phone", "Use digits, spaces, +, - and brackets, up to 20 characters."],
    [{ updatedAt: "yesterday" }, "updatedAt", "Reload the page and try again."],
  ])("refuses %j", (over, field, message) => {
    expect(problem(over)).toEqual({ code: "INVALID_INPUT", field, message });
  });

  it("GSTIN is required for Regular and Composition, optional for Not registered", () => {
    expect(problem({ gstRegistration: "COMPOSITION", gstin: "" })?.field).toBe("gstin");
    expect(problem({ gstRegistration: "UNREGISTERED", gstin: "" })).toBeNull();
    // ... but one that is given is still checked
    expect(problem({ gstRegistration: "UNREGISTERED", gstin: "BAD" })?.field).toBe("gstin");
  });

  it("optional fields may be left empty", () => {
    expect(problem({ addressLine: "", city: "", pincode: "", phone: "", email: "" })).toBeNull();
    expect(problem({ phone: "+91 98765-43210", pincode: "395003", email: "a@b.in" })).toBeNull();
  });
});

describe("complete enough to receive bills", () => {
  it("needs a registration, a state and, unless Not registered, a GSTIN", () => {
    const c = { gstRegistration: "REGULAR" as const, stateCode: "27", taxId: GSTIN };
    expect(isProfileComplete(c)).toBe(true);
    expect(isProfileComplete({ ...c, gstRegistration: null })).toBe(false);
    expect(isProfileComplete({ ...c, stateCode: null })).toBe(false);
    expect(isProfileComplete({ ...c, taxId: null })).toBe(false);
    expect(isProfileComplete({ ...c, gstRegistration: "COMPOSITION", taxId: null })).toBe(false);
    expect(isProfileComplete({ ...c, gstRegistration: "UNREGISTERED", taxId: null })).toBe(true);
  });
});
