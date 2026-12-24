// Reads the data model DBML and turns it into a simple structure
// used by the Prisma and GraphQL generators.
import { readFileSync } from 'node:fs';
import { Parser } from '@dbml/core';

export const DBML_PATH = new URL('../../docs/database/modelo-datos.dbml', import.meta.url);

export const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
export const pascal = (s) => {
  const c = camel(s);
  return c.charAt(0).toUpperCase() + c.slice(1);
};
// POSSession -> posSession, User -> user
export const lcfirst = (s) => {
  if (/^[A-Z]+$/.test(s)) return s.toLowerCase(); // POS -> pos
  const m = s.match(/^[A-Z]+(?=[A-Z][a-z])/);
  return m ? m[0].toLowerCase() + s.slice(m[0].length) : s.charAt(0).toLowerCase() + s.slice(1);
};
export const plural = (s) => {
  if (/[^aeiou]y$/i.test(s)) return s.slice(0, -1) + 'ies';
  if (/(s|x|z|ch|sh)$/i.test(s)) return s + 'es';
  return s + 's';
};

/**
 * Indexes Prisma cannot express (NULLS NOT DISTINCT, partial, expression-based
 * or with special methods). They are created with SQL in the migration.
 */
export const RAW_INDEXES = {
  car_unico: { nullsNotDistinct: true },
  categoria_nombre_unico: { nullsNotDistinct: true },
  alt_code_unico: { nullsNotDistinct: true },
  compat_unica: { nullsNotDistinct: true, where: '"car_id" IS NOT NULL' },
  compat_motor_unica: { nullsNotDistinct: true, where: '"engine_id" IS NOT NULL' },
  quant_unico: { nullsNotDistinct: true },
  equiv_par_unico: { where: '"is_bidirectional"' },
  picking_salida_unica: { where: `"picking_type" = 'OUTGOING_SALE' AND "status" <> 'CANCELLED'` },
  regla_producto_unica: { where: '"product_id" IS NOT NULL' },
  regla_categoria_unica: { where: '"product_category_id" IS NOT NULL' },
  procedimiento_vigente_unico: { where: '"is_current"' },
  sesion_caja_abierta_unica: { where: `"status" IN ('OPEN', 'CLOSING_CONTROL')` },
  sesion_cajero_abierta_unica: { where: `"status" IN ('OPEN', 'CLOSING_CONTROL')` },
};

/** Indexes that are not in the DBML but are in modelo-postgresql.sql (v2.2). */
export const EXTRA_SQL = [
  `CREATE INDEX "product_embedding_hnsw_idx" ON "Product" USING hnsw ("embedding" vector_cosine_ops) WHERE "is_active" AND "embedding" IS NOT NULL;`,
  `CREATE INDEX "knowledge_embedding_hnsw_idx" ON "KnowledgeChunk" USING hnsw ("embedding" vector_cosine_ops) WHERE "is_active";`,
  `CREATE INDEX "knowledge_search_gin_idx" ON "KnowledgeChunk" USING gin ("content_tsv") WHERE "is_active";`,
  `CREATE OR REPLACE FUNCTION audit_log_immutable() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'AuditLog is append-only: % is not allowed (RNF-02)', TG_OP USING ERRCODE = '55000'; END; $$ LANGUAGE plpgsql;`,
  `DROP TRIGGER IF EXISTS trg_audit_log_no_update ON "AuditLog";`,
  `CREATE TRIGGER trg_audit_log_no_update BEFORE UPDATE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();`,
  `DROP TRIGGER IF EXISTS trg_audit_log_no_delete ON "AuditLog";`,
  `CREATE TRIGGER trg_audit_log_no_delete BEFORE DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_immutable();`,
  `DROP TRIGGER IF EXISTS trg_audit_log_no_truncate ON "AuditLog";`,
  `CREATE TRIGGER trg_audit_log_no_truncate BEFORE TRUNCATE ON "AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION audit_log_immutable();`,
];

export function loadModel() {
  const source = readFileSync(DBML_PATH, 'utf8');
  const tableSections = new Map();
  let currentSection = null;
  for (const line of source.split(/\r?\n/)) {
    const sectionMatch = line.match(/^\/\/\s*(\d+)\.\s*(.+)$/);
    if (sectionMatch) {
      currentSection = Number(sectionMatch[1]);
      continue;
    }
    const tableMatch = line.match(/^Table\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
    if (tableMatch) {
      tableSections.set(tableMatch[1], currentSection);
    }
  }

  const db = new Parser().parse(source, 'dbmlv2');
  const schema = db.schemas[0];

  const enums = schema.enums.map((e) => ({ name: e.name, values: e.values.map((v) => v.name) }));
  const enumNames = new Set(enums.map((e) => e.name));

  const tables = schema.tables.map((t) => ({
    name: t.name,
    section: tableSections.get(t.name) ?? null,
    note: t.note ?? null,
    fields: t.fields.map((f) => ({
      name: f.name,
      prop: camel(f.name),
      typeName: f.type.type_name.replace(/\(.*$/, ''),
      typeArgs: f.type.args ?? null,
      rawType: f.type.type_name,
      isEnum: enumNames.has(f.type.type_name),
      pk: !!f.pk,
      increment: !!f.increment,
      unique: !!f.unique,
      notNull: !!f.not_null || !!f.pk,
      default: f.dbdefault ?? null,
      note: f.note ?? null,
      checks: (f.checks ?? []).map((c) => ({ name: c.name, expression: c.expression })),
    })),
    indexes: t.indexes.map((i) => ({
      name: i.name ?? null,
      unique: !!i.unique,
      pk: !!i.pk,
      note: i.note ?? null,
      columns: i.columns.map((c) => ({ value: c.value, type: c.type })),
    })),
    checks: (t.checks ?? []).map((c) => ({ name: c.name, expression: c.expression })),
  }));

  // References: the '*' endpoint (or the one holding the FK in 1:1) owns the FK.
  const refs = schema.refs.map((r) => {
    const [a, b] = r.endpoints;
    let from, to, oneToOne = false;
    if (a.relation === '*' && b.relation === '1') [from, to] = [a, b];
    else if (b.relation === '*' && a.relation === '1') [from, to] = [b, a];
    else {
      // 1:1 — the FK is the field that is not the PK
      oneToOne = true;
      [from, to] = a.fieldNames[0] === 'id' ? [b, a] : [a, b];
    }
    return {
      fromTable: from.tableName,
      fromFields: from.fieldNames,
      toTable: to.tableName,
      toFields: to.fieldNames,
      oneToOne,
      onDelete: r.onDelete ?? null,
      onUpdate: r.onUpdate ?? null,
    };
  });

  return { enums, tables, refs };
}
