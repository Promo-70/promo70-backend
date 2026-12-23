-- Prevent duplicate products within the same promotion (SC-03 RT-02).
-- Existing duplicates keep the lowest id per (promotion_id, product_id). A duplicate already used by a
-- sale line cannot be removed: the migration stops so it can be fixed by hand.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "PromotionLine" pl
    JOIN "SaleLine" sl ON sl.promotion_line_id = pl.id
    WHERE EXISTS (
      SELECT 1 FROM "PromotionLine" k
      WHERE k.promotion_id = pl.promotion_id AND k.product_id = pl.product_id AND k.id < pl.id
    )
  ) THEN
    RAISE EXCEPTION 'PromotionLine has duplicate (promotion_id, product_id) rows referenced by SaleLine.promotion_line_id; repoint those sale lines to the lowest id and run the migration again';
  END IF;

  DELETE FROM "PromotionLine" pl
  WHERE EXISTS (
    SELECT 1 FROM "PromotionLine" k
    WHERE k.promotion_id = pl.promotion_id AND k.product_id = pl.product_id AND k.id < pl.id
  );
END $$;

CREATE UNIQUE INDEX "promocion_producto_unico" ON "PromotionLine"("promotion_id", "product_id");
