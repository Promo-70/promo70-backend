-- SC-02: an OUTGOING_WARRANTY picking belongs to a warranty claim. Separate from the enum value, which
-- PostgreSQL does not let the same transaction use.
ALTER TABLE "StockPicking" DROP CONSTRAINT "picking_documento_origen";
ALTER TABLE "StockPicking" ADD CONSTRAINT "picking_documento_origen" CHECK ((picking_type <> 'INCOMING_PURCHASE' OR purchase_id IS NOT NULL) AND (picking_type <> 'INCOMING_RETURN' OR warranty_claim_id IS NOT NULL) AND (picking_type <> 'OUTGOING_SALE' OR sale_id IS NOT NULL) AND (picking_type <> 'INCOMING_CANCELLATION' OR sale_id IS NOT NULL) AND (picking_type <> 'OUTGOING_WARRANTY' OR warranty_claim_id IS NOT NULL));
