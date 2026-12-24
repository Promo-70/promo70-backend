-- Inventory costing method (COSTING_METHOD): AVERAGE (weighted average) by default, or FIFO.
-- Stock movements read it, so it must exist in every environment, not only after the seed.
INSERT INTO "SystemParameter" ("public_id", "param_key", "param_value", "data_type", "description")
VALUES (uuidv7(), 'COSTING_METHOD', 'AVERAGE', 'STRING', 'Costeo de las salidas de inventario: AVERAGE (promedio ponderado, recalculado en cada entrada) o FIFO (primeras entradas, primeras salidas, por capas de costo). Aplica a los movimientos nuevos')
ON CONFLICT ("param_key") DO NOTHING;
