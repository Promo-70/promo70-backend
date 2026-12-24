-- SC-02: units that leave to the customer because of a warranty claim (a rejected part handed back,
-- or the replacement unit of an approved claim). OUTGOING_SALE is one per sale (picking_salida_unica),
-- so these exits get their own picking type tied to the claim.
ALTER TYPE "PickingType" ADD VALUE IF NOT EXISTS 'OUTGOING_WARRANTY';
