-- One running POS session (OPEN or CLOSING_CONTROL) per POS and per cashier (AF-05, openPosSession).

-- Refuse to run when a POS or a cashier already has two running sessions: they are cash sessions and
-- must be closed by hand (cash closing), never by a migration.
DO $$
DECLARE
  duplicates text;
BEGIN
  SELECT string_agg(d.label, ', ')
  INTO duplicates
  FROM (
    SELECT format('POS %s (%s sessions)', "pos_id", count(*)) AS label
    FROM "POSSession"
    WHERE "status" IN ('OPEN', 'CLOSING_CONTROL')
    GROUP BY "pos_id"
    HAVING count(*) > 1
    UNION ALL
    SELECT format('cashier %s (%s sessions)', "cashier_id", count(*))
    FROM "POSSession"
    WHERE "status" IN ('OPEN', 'CLOSING_CONTROL')
    GROUP BY "cashier_id"
    HAVING count(*) > 1
  ) d;
  IF duplicates IS NOT NULL THEN
    RAISE EXCEPTION 'POSSession has more than one running session for: %. Close them before applying this migration.', duplicates;
  END IF;
END $$;

CREATE UNIQUE INDEX "sesion_caja_abierta_unica" ON "POSSession" ("pos_id") WHERE "status" IN ('OPEN', 'CLOSING_CONTROL');
CREATE UNIQUE INDEX "sesion_cajero_abierta_unica" ON "POSSession" ("cashier_id") WHERE "status" IN ('OPEN', 'CLOSING_CONTROL');
