import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };
// Writes to one item queue on its row lock, and a burst can wait for a pooled
// connection: give a transaction 10 s to start and 20 s to finish (defaults 2 s / 5 s).
export const prisma = g.prisma ?? new PrismaClient({ transactionOptions: { maxWait: 10_000, timeout: 20_000 } });
if (process.env.NODE_ENV !== "production") g.prisma = prisma;

const TENANT_MODELS = [
  "Contact",
  "Item",
  "ItemKind",
  "Unit",
  "Warehouse",
  "StockMovement",
  "StockBalance",
  "Purchase",
  "PurchaseLine",
  "PurchaseOrder",
  "PurchaseOrderLine",
  "Sale",
  "SaleLine",
  "Quotation",
  "QuotationLine",
  "Challan",
  "ChallanLine",
  "Payment",
  "PaymentAllocation",
  "MoneyAccount",
  "MoneyEntry",
  "OpeningDue",
  "Note",
  "NoteLine",
  "Recipe",
  "RecipeLine",
  "ProductionOrder",
  "ProductionOrderLine",
  "ProductionRun",
  "NumberSequence",
  "AuditLog",
  "Membership",
  "CustomFieldDefinition",
];

/**
 * Tenant-scoped access. Always use db(companyId) in app code, never raw `prisma`,
 * so a query can never leak another company's data.
 */
/* eslint-disable @typescript-eslint/no-explicit-any -- Prisma hands the extension untyped args */
export function db(companyId: string) {
  return prisma.$extends({
    // Which company this client and its transactions are scoped to, for code that also writes raw SQL.
    client: { $companyId: () => companyId },
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_MODELS.includes(model)) return query(args);
          const a = args as any;
          if (operation === "create") {
            a.data = { ...a.data, companyId };
          } else if (
            operation === "createMany" ||
            operation === "createManyAndReturn"
          ) {
            a.data = (Array.isArray(a.data) ? a.data : [a.data]).map(
              (d: any) => ({ ...d, companyId })
            );
          } else {
            a.where = { ...(a.where ?? {}), companyId };
            if (operation === "upsert") {
              a.create = { ...a.create, companyId };
            }
            // companyId never changes after creation; a caller that tries is a bug.
            for (const k of ["data", "update"]) {
              if (a[k]?.companyId !== undefined || a[k]?.company !== undefined) {
                throw new Error(`${model}.${operation}: companyId cannot be changed.`);
              }
            }
          }
          return query(a);
        },
      },
    },
  });
}