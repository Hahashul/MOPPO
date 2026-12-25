-- Alone on purpose: a new enum value can't be used in the transaction that adds it.
ALTER TYPE "ProductionStatus" ADD VALUE 'PART_DONE' BEFORE 'COMPLETED';
