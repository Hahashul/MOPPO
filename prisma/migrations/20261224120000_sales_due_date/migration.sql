-- Optional due date on sales invoices. Additive: one nullable column, no row changes.
-- Rollback while nothing uses it (kept as a note, never run by Prisma):
--   ALTER TABLE "Sale" DROP COLUMN "dueDate";

SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Sale" ADD COLUMN "dueDate" DATE;
