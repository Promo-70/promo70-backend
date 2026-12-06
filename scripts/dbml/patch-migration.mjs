// Completes a migration created with `prisma migrate dev --create-only`:
//  1. adds NULLS NOT DISTINCT to the unique indexes listed in prisma/sql/nulls-not-distinct.json
//  2. adds the statements from prisma/sql/constraints.sql that are not yet in any previous
//     migration (CHECK, partial indexes, expression indexes, HNSW, GIN)
// Usage: node scripts/dbml/patch-migration.mjs prisma/migrations/<folder>
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const [dir] = process.argv.slice(2);
if (!dir) throw new Error('Specify the migration folder');
const file = join(dir, 'migration.sql');
let sql = readFileSync(file, 'utf8');

const names = JSON.parse(readFileSync(new URL('../../prisma/sql/nulls-not-distinct.json', import.meta.url), 'utf8'));
let patched = 0;
for (const name of names) {
  // Prisma writes: CREATE UNIQUE INDEX "x" ON "T"("a", "b");
  const re = new RegExp(`(CREATE UNIQUE INDEX "${name}" ON "[^"]+" ?\\([^;]*\\));`);
  if (re.test(sql) && !new RegExp(`"${name}"[^;]*NULLS NOT DISTINCT`).test(sql)) {
    sql = sql.replace(re, '$1 NULLS NOT DISTINCT;');
    patched++;
  }
}

// Statements already applied by previous migrations (folders sort by date)
const migrationsDir = dirname(resolve(dir));
const current = basename(resolve(dir));
const previous = readdirSync(migrationsDir)
  .filter((d) => d < current && existsSync(join(migrationsDir, d, 'migration.sql')))
  .map((d) => readFileSync(join(migrationsDir, d, 'migration.sql'), 'utf8'))
  .join('\n');

const statements = readFileSync(new URL('../../prisma/sql/constraints.sql', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l.trim() && !l.startsWith('--'));
const pending = statements.filter((s) => !previous.includes(s) && !sql.includes(s));

if (pending.length) {
  sql += `\n-- ===================================================================\n-- Constraints Prisma cannot express (prisma/sql/constraints.sql)\n-- ===================================================================\n${pending.join('\n')}\n`;
}
writeFileSync(file, sql);
console.log(`${file}: ${patched} indexes with NULLS NOT DISTINCT, ${pending.length} new constraints`);
