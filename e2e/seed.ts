// Creates a fresh QA company for one e2e run on the Neon test branch.
// Passwords are generated here, handed to the tests through process.env, and never printed or stored.
import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { seedItemSetup } from "../src/backend/modules/item-setup/defaults";
import { testDatabaseEnv } from "../test/db-env";

export type SeedResult = { companyId: string; ownerEmail: string; staffEmail: string };

const E2E_FOOTER = "QA footer: thank you for your business";

export async function seedE2e() {
  // Refuses a missing or live database URL (R2/R3); the client below can only reach the test branch.
  const prisma = new PrismaClient({ datasourceUrl: testDatabaseEnv().DATABASE_URL });
  const tag = `qa${Date.now()}`;
  const ownerPassword = randomBytes(12).toString("base64url");
  const staffPassword = randomBytes(12).toString("base64url");
  const adminPassword = randomBytes(12).toString("base64url");
  const ownerEmail = `${tag}-owner@e2e.moppo.test`;
  const staffEmail = `${tag}-staff@e2e.moppo.test`;
  const adminEmail = `${tag}-admin@e2e.moppo.test`;
  const compPassword = randomBytes(12).toString("base64url");
  const compEmail = `${tag}-comp@e2e.moppo.test`;

  const companyId = await prisma.$transaction(async (tx) => {
    // A complete GST profile, so bills can be received (Settings > Company is otherwise empty).
    const c = await tx.company.create({
      data: { name: `QA e2e ${tag}`, gstRegistration: "REGULAR", taxId: "27QAE2E0000Q1Z5", stateCode: "27", addressLine: "1 QA Road", city: "Mumbai", pincode: "400001", settings: { invoicePrefix: "QAI", invoiceFooter: E2E_FOOTER } },
    });
    await tx.warehouse.create({ data: { companyId: c.id, name: "Main Store", isDefault: true } });
    await seedItemSetup(tx, c.id);
    for (const [role, email, password] of [
      ["OWNER", ownerEmail, ownerPassword],
      ["ADMIN", adminEmail, adminPassword],
      ["STAFF", staffEmail, staffPassword],
    ] as const) {
      const user = await tx.user.create({ data: { name: `QA ${role}`, email, passwordHash: await bcrypt.hash(password, 10) } });
      await tx.membership.create({ data: { userId: user.id, companyId: c.id, role } });
    }
    const kind = await tx.itemKind.findFirstOrThrow({ where: { companyId: c.id, name: "Raw material" } });
    const unit = await tx.unit.findFirstOrThrow({ where: { companyId: c.id, name: "Piece" } });
    for (const name of ["QA Copper wire", "QA LED chip", "QA Housing"]) {
      await tx.item.create({
        data: { companyId: c.id, kindId: kind.id, unitId: unit.id, unit: unit.name, name, sku: name.toUpperCase().replace(/ /g, "-"), taxRate: 18 },
      });
    }
    await tx.contact.create({ data: { companyId: c.id, type: "SUPPLIER", name: "QA Supplier" } });
    await tx.contact.create({ data: { companyId: c.id, type: "CUSTOMER", name: "QA Customer", address: { state: "Maharashtra" } } });
    await tx.contact.create({ data: { companyId: c.id, type: "CUSTOMER", name: "QA Delhi Customer", address: { state: "Delhi" } } });
    // One contact per payments test, so each test's balances start at zero.
    for (let n = 1; n <= 9; n++) await tx.contact.create({ data: { companyId: c.id, type: "CUSTOMER", name: `QA Pay Cust ${n}`, address: { state: "Maharashtra" } } });
    for (const name of ["QA Pay Follow", "QA Pay Guard"]) await tx.contact.create({ data: { companyId: c.id, type: "CUSTOMER", name, address: { state: "Maharashtra" } } });
    for (let n = 1; n <= 2; n++) await tx.contact.create({ data: { companyId: c.id, type: "SUPPLIER", name: `QA Pay Sup ${n}` } });
    // The reports tests: one customer and one supplier of their own, so their figures start at zero.
    await tx.contact.create({ data: { companyId: c.id, type: "CUSTOMER", name: "QA Report Cust", address: { state: "Maharashtra" } } });
    await tx.contact.create({ data: { companyId: c.id, type: "SUPPLIER", name: "QA Report Sup" } });
    // The chart spec has its own two, so the registers spec finds only its own documents.
    await tx.contact.create({ data: { companyId: c.id, type: "CUSTOMER", name: "QA Chart Cust", address: { state: "Maharashtra" } } });
    await tx.contact.create({ data: { companyId: c.id, type: "SUPPLIER", name: "QA Chart Sup" } });

    // A second company on the composition scheme: its invoices are bills of supply.
    const comp = await tx.company.create({
      data: { name: `QA comp ${tag}`, gstRegistration: "COMPOSITION", taxId: "27QAEEE0001Q1Z8", stateCode: "27" },
    });
    await tx.warehouse.create({ data: { companyId: comp.id, name: "Main Store", isDefault: true } });
    await seedItemSetup(tx, comp.id);
    const compUser = await tx.user.create({ data: { name: "QA COMP", email: compEmail, passwordHash: await bcrypt.hash(compPassword, 10) } });
    await tx.membership.create({ data: { userId: compUser.id, companyId: comp.id, role: "OWNER" } });
    await tx.contact.create({ data: { companyId: comp.id, type: "CUSTOMER", name: "QA Comp Customer", address: { state: "Maharashtra" } } });
    return c.id;
  }, { timeout: 60_000 });
  await prisma.$disconnect();

  // Read by the tests as process.env.E2E_OWNER_EMAIL, E2E_OWNER_PASSWORD, E2E_STAFF_EMAIL, E2E_STAFF_PASSWORD.
  Object.assign(process.env, {
    E2E_OWNER_EMAIL: ownerEmail,
    E2E_OWNER_PASSWORD: ownerPassword,
    E2E_STAFF_EMAIL: staffEmail,
    E2E_STAFF_PASSWORD: staffPassword,
    E2E_ADMIN_EMAIL: adminEmail,
    E2E_ADMIN_PASSWORD: adminPassword,
    E2E_COMP_EMAIL: compEmail,
    E2E_COMP_PASSWORD: compPassword,
  });
  return { companyId, ownerEmail, staffEmail } satisfies SeedResult;
}
