-- Prevent duplicate products within the same promotion (SC-03 RT-02)
CREATE UNIQUE INDEX "promocion_producto_unico" ON "PromotionLine"("promotion_id", "product_id");
