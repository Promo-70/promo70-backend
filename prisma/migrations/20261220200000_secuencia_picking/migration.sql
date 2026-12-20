-- SE-07: stock document numbers (REC-000001, DEV-000001) come from a sequence, never from a max() read
CREATE SEQUENCE IF NOT EXISTS "stock_picking_number_seq" START WITH 1;
