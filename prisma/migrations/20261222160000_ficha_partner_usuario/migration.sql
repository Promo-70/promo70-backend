-- GC-04: every user has a partner record. The record created for a new user has no tax id until it
-- is completed, so tax_id becomes optional (UNIQUE still applies to the values present).
ALTER TABLE "Partner" ALTER COLUMN "tax_id" DROP NOT NULL;

-- Creates the partner of a user inserted without one (register, generic createUser, seeds), and refuses
-- to leave a user without a partner afterwards.
CREATE OR REPLACE FUNCTION user_ensure_partner() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.partner_id IS NULL THEN
    IF TG_OP = 'UPDATE' THEN
      RAISE EXCEPTION 'User % must keep a partner record', NEW.id USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO "Partner" ("public_id", "name", "partner_type", "email", "updated_at")
    VALUES (uuidv7(), NEW.full_name, 'CUSTOMER', NEW.email, now())
    RETURNING "id" INTO NEW.partner_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "User_ensure_partner"
BEFORE INSERT OR UPDATE OF "partner_id" ON "User"
FOR EACH ROW EXECUTE FUNCTION user_ensure_partner();

-- Existing users without a partner get one.
DO $$
DECLARE u RECORD;
DECLARE p BIGINT;
BEGIN
  FOR u IN SELECT "id", "full_name", "email" FROM "User" WHERE "partner_id" IS NULL LOOP
    INSERT INTO "Partner" ("public_id", "name", "partner_type", "email", "updated_at")
    VALUES (uuidv7(), u.full_name, 'CUSTOMER', u.email, now())
    RETURNING "id" INTO p;
    UPDATE "User" SET "partner_id" = p WHERE "id" = u.id;
  END LOOP;
END $$;

-- Sale numbers (GC-04): V-000001. A quotation keeps its number when it becomes an order.
CREATE SEQUENCE IF NOT EXISTS "sale_order_number_seq" START WITH 1;
