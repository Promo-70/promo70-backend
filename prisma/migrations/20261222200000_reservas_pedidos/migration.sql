-- GC-05: online orders reserve stock; a job releases expired reservations every minute.
CREATE INDEX IF NOT EXISTS "reserva_venta" ON "StockReservation"("sale_id");
CREATE INDEX IF NOT EXISTS "reserva_vencimiento" ON "StockReservation"("status", "expires_at");
