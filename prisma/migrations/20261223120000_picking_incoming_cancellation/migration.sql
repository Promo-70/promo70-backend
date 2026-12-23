-- GC-10: stock returned by the annulment of a sale. INCOMING_RETURN needs a warranty claim, so the
-- reversal of a sale's stock-out gets its own picking type tied to the sale.
ALTER TYPE "PickingType" ADD VALUE IF NOT EXISTS 'INCOMING_CANCELLATION';
