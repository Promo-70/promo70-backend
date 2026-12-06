// Names of the relation fields added to each model from the DBML references.
import { camel, lcfirst, pascal, plural } from './parse.mjs';

/**
 * For each reference returns:
 *  - forward: field on the table holding the FK (e.g. Car.carModel)
 *  - back: inverse field on the referenced table (e.g. CarModel.cars)
 *  - relationName: unique relation name in Prisma
 */
export function buildRelations(model) {
  const used = new Map(); // table -> Set of taken names
  for (const t of model.tables) used.set(t.name, new Set(t.fields.map((f) => f.prop)));

  const take = (table, wanted, fallback) => {
    const names = used.get(table);
    let name = wanted;
    if (names.has(name)) name = fallback;
    let i = 2;
    while (names.has(name)) name = `${fallback}${i++}`;
    names.add(name);
    return name;
  };

  const pairCount = new Map();
  for (const r of model.refs) {
    const k = `${r.fromTable}->${r.toTable}`;
    pairCount.set(k, (pairCount.get(k) ?? 0) + 1);
  }

  return model.refs.map((r) => {
    const fk = r.fromFields[0];
    // partner_id -> partner; verified_by -> verifiedByUser (the verifiedBy scalar already exists)
    const base = fk.endsWith('_id') ? camel(fk.slice(0, -3)) : camel(fk) + r.toTable;
    const forward = take(r.fromTable, base, base + r.toTable);

    const many = pairCount.get(`${r.fromTable}->${r.toTable}`) > 1 || r.fromTable === r.toTable;
    const collection = r.oneToOne ? lcfirst(r.fromTable) : plural(lcfirst(r.fromTable));
    const wantedBack = many ? `${collection}As${pascal(fk.replace(/_id$/, ''))}` : collection;
    const back = take(r.toTable, wantedBack, `${wantedBack}Rel`);

    return { ...r, fk, forward, back, relationName: `${r.fromTable}_${fk}` };
  });
}
