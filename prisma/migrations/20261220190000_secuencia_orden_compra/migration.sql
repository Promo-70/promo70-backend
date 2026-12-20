-- SE-05: purchase order numbers come from a sequence, never from a max() read (no duplicates under concurrency)
CREATE SEQUENCE IF NOT EXISTS "purchase_order_number_seq" START WITH 1;
