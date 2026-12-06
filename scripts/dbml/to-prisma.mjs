// Generates prisma/schema.prisma and prisma/sql/constraints.sql from the DBML.
// Usage: node scripts/dbml/to-prisma.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { EXTRA_SQL, RAW_INDEXES, loadModel } from './parse.mjs';
import { buildRelations } from './relations.mjs';

const model = loadModel();
const relations = buildRelations(model);
const tableByName = new Map(model.tables.map((t) => [t.name, t]));

const doc = (text, indent = '') =>
  text ? text.split('\n').map((l) => `${indent}/// ${l.trim()}`).join('\n') + '\n' : '';

function prismaType(f) {
  if (f.isEnum) return { type: f.typeName, native: '' };
  const [p, s] = (f.typeArgs ?? '').split(',').map((x) => x?.trim());
  switch (f.typeName) {
    case 'bigint': return { type: 'BigInt', native: '' };
    case 'int': case 'integer': return { type: 'Int', native: '' };
    case 'smallint': return { type: 'Int', native: '@db.SmallInt' };
    case 'varchar': return { type: 'String', native: p ? `@db.VarChar(${p})` : '' };
    case 'char': return { type: 'String', native: `@db.Char(${p ?? 1})` };
    case 'text': return { type: 'String', native: '' };
    case 'uuid': return { type: 'String', native: '@db.Uuid' };
    case 'bool': case 'boolean': return { type: 'Boolean', native: '' };
    case 'timestamptz': return { type: 'DateTime', native: '@db.Timestamptz(6)' };
    case 'timestamp': return { type: 'DateTime', native: '@db.Timestamp(6)' };
    case 'date': return { type: 'DateTime', native: '@db.Date' };
    case 'decimal': case 'numeric': return { type: 'Decimal', native: p ? `@db.Decimal(${p}, ${s ?? 0})` : '' };
    case 'jsonb': return { type: 'Json', native: '' };
    case 'json': return { type: 'Json', native: '@db.Json' };
    case 'vector': case 'tsvector': return { type: `Unsupported("${f.rawType}")`, native: '', unsupported: true };
    default: throw new Error(`Unmapped type: ${f.rawType} (${f.name})`);
  }
}

function prismaDefault(f) {
  if (f.increment) return '@default(autoincrement())';
  const d = f.default;
  if (!d) return f.typeName === 'uuid' && f.name === 'public_id' ? '@default(uuid(7))' : '';
  if (d.type === 'expression') {
    if (d.value.trim() === 'now()') return '@default(now())';
    return `@default(dbgenerated(${JSON.stringify(d.value)}))`;
  }
  if (d.type === 'boolean') return `@default(${d.value})`;
  if (d.type === 'number') return `@default(${d.value})`;
  if (f.isEnum) return `@default(${d.value})`;
  return `@default(${JSON.stringify(d.value)})`;
}

const rawSql = [];
const nullsNotDistinct = [];
const q = (id) => `"${id}"`;

let out = `// GENERATED FILE by scripts/dbml/to-prisma.mjs from docs/database/modelo-datos.dbml
// Do not edit by hand: change the DBML and regenerate (pnpm db:generate-schema).

generator client {
  provider               = "prisma-client"
  output                 = "../src/generated/prisma"
  moduleFormat           = "esm"
  importFileExtension    = "js"
  runtime                = "nodejs"
  previewFeatures        = ["postgresqlExtensions"]
}

datasource db {
  provider   = "postgresql"
  extensions = [vector]
}
`;

for (const e of model.enums) {
  out += `\nenum ${e.name} {\n${e.values.map((v) => `  ${v}`).join('\n')}\n}\n`;
}

for (const t of model.tables) {
  const lines = [];
  for (const f of t.fields) {
    const { type, native } = prismaType(f);
    const optional = !f.notNull && !f.pk ? '?' : '';
    const attrs = [
      f.pk ? '@id' : '',
      f.unique && !f.pk ? '@unique' : '',
      prismaDefault(f),
      f.prop !== f.name ? `@map("${f.name}")` : '',
      native,
    ].filter(Boolean);
    lines.push(doc(f.note, '  ') + `  ${f.prop} ${type}${optional} ${attrs.join(' ')}`.trimEnd());
    for (const c of f.checks) rawSql.push(`ALTER TABLE ${q(t.name)} ADD CONSTRAINT ${q(c.name ?? `${t.name}_${f.name}_check`)} CHECK (${c.expression});`);
  }

  // Outgoing relations (this table holds the FK)
  for (const r of relations.filter((r) => r.fromTable === t.name)) {
    const fkField = t.fields.find((f) => f.name === r.fk);
    const optional = fkField.notNull ? '' : '?';
    const target = tableByName.get(r.toTable).fields.find((f) => f.name === r.toFields[0]);
    const onDelete = r.onDelete ? `, onDelete: ${pascalAction(r.onDelete)}` : '';
    lines.push(
      `  ${r.forward} ${r.toTable}${optional} @relation("${r.relationName}", fields: [${fkField.prop}], references: [${target.prop}]${onDelete})`,
    );
  }
  // Incoming relations
  for (const r of relations.filter((r) => r.toTable === t.name)) {
    lines.push(`  ${r.back} ${r.fromTable}${r.oneToOne ? '?' : '[]'} @relation("${r.relationName}")`);
  }

  const block = [];
  const propOf = (col) => t.fields.find((f) => f.name === col)?.prop ?? col;
  for (const i of t.indexes) {
    const hasExpr = i.columns.some((c) => c.type !== 'column');
    const raw = i.name ? RAW_INDEXES[i.name] : undefined;
    // NULLS NOT DISTINCT without WHERE: declared as @@unique (Prisma knows it and does not drop it in
    // future migrations) and patch-migration.mjs adds NULLS NOT DISTINCT to the generated SQL.
    if (raw?.nullsNotDistinct && !raw.where && !hasExpr) {
      nullsNotDistinct.push(i.name);
    } else if (raw || hasExpr) {
      const cols = i.columns.map((c) => (c.type === 'column' ? q(c.value) : c.value)).join(', ');
      rawSql.push(
        `CREATE ${i.unique ? 'UNIQUE ' : ''}INDEX ${q(i.name)} ON ${q(t.name)} (${cols})` +
          `${raw?.nullsNotDistinct ? ' NULLS NOT DISTINCT' : ''}${raw?.where ? ` WHERE ${raw.where}` : ''};`,
      );
      continue;
    }
    const cols = i.columns.map((c) => propOf(c.value)).join(', ');
    const map = i.name ? `, map: "${i.name}"` : '';
    if (i.pk) block.push(`  @@id([${cols}]${map})`);
    else if (i.unique) block.push(`  @@unique([${cols}]${map})`);
    else block.push(`  @@index([${cols}]${map})`);
  }
  for (const c of t.checks) rawSql.push(`ALTER TABLE ${q(t.name)} ADD CONSTRAINT ${q(c.name ?? `${t.name}_check`)} CHECK (${c.expression});`);

  out += `\n${doc(t.note)}model ${t.name} {\n${lines.join('\n')}\n${block.length ? '\n' + block.join('\n') + '\n' : ''}}\n`;
}

function pascalAction(a) {
  const m = { cascade: 'Cascade', restrict: 'Restrict', 'set null': 'SetNull', 'no action': 'NoAction', 'set default': 'SetDefault' };
  return m[a.toLowerCase()] ?? a;
}

mkdirSync(new URL('../../prisma/sql/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../prisma/schema.prisma', import.meta.url), out);
writeFileSync(
  new URL('../../prisma/sql/nulls-not-distinct.json', import.meta.url),
  JSON.stringify(nullsNotDistinct, null, 2) + '\n',
);
writeFileSync(
  new URL('../../prisma/sql/constraints.sql', import.meta.url),
  `-- GENERATED by scripts/dbml/to-prisma.mjs\n-- Constraints Prisma cannot express: CHECK, NULLS NOT DISTINCT indexes, partial, expression-based, HNSW and GIN.\n\n` +
    [...rawSql, ...EXTRA_SQL].join('\n') + '\n',
);
console.log(`schema.prisma: ${model.enums.length} enums, ${model.tables.length} models, ${relations.length} relations; constraints.sql: ${rawSql.length + EXTRA_SQL.length} statements`);
