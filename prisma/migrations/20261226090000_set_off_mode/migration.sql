-- Batch 8: its own file, because Postgres can't use a new enum value in the transaction that adds it.
ALTER TYPE "PaymentMode" ADD VALUE 'SET_OFF';
