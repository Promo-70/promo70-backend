// Generates the GraphQL layer (@nestjs/graphql code first) from the DBML:
//   src/graphql/generated/enums.ts      registerEnumType for each Prisma enum
//   src/graphql/generated/models.ts     @ObjectType per table (scalars only; relations are handled by the resolvers)
//   src/graphql/generated/inputs.ts     <Model>CreateInput, <Model>UpdateInput, <Model>WhereInput
//   src/graphql/generated/resolvers/*.resolver.ts  CRUD + relation fields
//   src/graphql/generated/index.ts      list of resolvers
// Usage: node scripts/dbml/to-graphql.mjs
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { lcfirst, loadModel, plural } from './parse.mjs';
import { buildRelations } from './relations.mjs';

// Credentials and session tokens never go through the generic CRUD: the auth module owns them.
const HIDDEN_TABLES = new Set(['UserSecurity', 'UserToken']);
// Tables whose queries and mutations belong to a hand-written module (validation and business rules).
// They keep their GraphQL type and relation fields here; only the generic CRUD and its inputs are left out.
const MODULE_OWNED = new Set([
  'ProductCategory', 'Product', 'ProductAlternateCode', 'ProductEquivalence', 'ProductCompatibility', // src/catalog
  'PriceList', 'PriceListRule', 'PriceListCustomerCategory', // src/price-lists
  'Rate', // src/pricing (validated and audited)
  'Purchase', 'PurchaseLine', // src/purchasing (orders only through issuePurchaseOrder)
  'AssistantQuery', // src/assistant (rows written only by askAssistant)
  'TechnicalSource', 'ControlQueryRun', // src/technical-sources (upload, control runs and publication only through SE-04)
  'KnowledgeChunk', // written by SE-04 ingestion and TH-02 indexing; no generic CRUD so procedure chunks stay behind the role filter
  'ImportBatch', // src/imports (validated, approved and imported only through PL-19)
  'Partner', // src/partners (validated and audited, GC-04)
  'Sale', 'SaleLine', 'Payment', 'PaymentPartial', 'Invoice', 'InvoiceLine', // src/sales and src/orders (quotes, orders, counter sales and payments only through their services, GC-03)
  'POS', 'POSSession', 'POSSessionLine', // src/cash-closing (cash closing with currency separation and difference authorization, AF-05)
  'StockReservation', // src/orders (reserved, released and consumed only through ReservationsService, GC-05)
  'StockPicking', 'StockMove', 'StockMoveLine', 'StockQuant', 'StockLayer', // src/inventory (stock only through InventoryService)
  'StockInventoryCount', 'StockInventoryCountLine', // src/inventory (counts and approved adjustments only through CountingService, SE-08)
  'SystemParameter', // src/system-parameters (catalog of keys, validated and audited)
  'SyncQueueLog', // src/sync (offline sync queue with idempotency, conflict detection and review, PL-01)
  'Role', 'Permission', 'RolePermission', 'UserRole', // src/rbac
  'AuditLog', // src/audit (append-only, read via AuditResolver)
  'ProcedureDocument', 'ProcedureRoleAccess', 'SupervisedPractice', // src/procedures (TH-01 / TH-02)
  'Promotion', 'PromotionLine', // src/promotions (SC-03)
  'WarrantyClaim', // src/after-sales (SC-01 / SC-02)
  'ClientCar', // src/customers (SC-04)
  'UserDevice', 'NotificationLog', // src/notifications (PL-18)
]);
// Module-owned tables whose permissions are seeded by their module under its own codes, so no
// generic `<module>.<entity>.<action>` codes are emitted for them (they would guard nothing).
// Generic queries kept, generic mutations removed: writes go through a hand-written module.
const READ_ONLY_CRUD = new Set([
  'User', // src/users (staff accounts with roles and invitation, activation audited; PL-16)
]);
const OWN_PERMISSIONS = new Set([
  'Promotion', 'PromotionLine', // promotions.promotion.* (prisma/seed.ts, src/rbac/rules.ts)
  'StockInventoryCount', 'StockInventoryCountLine', // inventory.count.* and inventory.adjustment.approve (SE-08)
  'WarrantyClaim', // aftersales.claim.* (SC-01 / SC-02)
  'ClientCar', // customers.profile.read (SC-04); a customer's own cars need only a token
  'UserDevice', 'NotificationLog', // staff-owned notifications & devices (PL-18)
]);
// Lists that belong to an aggregate a module hands out as a whole, although the child table sits in
// another RBAC module: whoever may read the parent through the module sees them (e.g. a customer's
// order and its reservations). Lists between module-owned tables of the same module are exempt too.
const AGGREGATE_LISTS = new Set(['Sale.stockReservations']);
// Read permission of tables in OWN_PERMISSIONS (no generic code), for the rules of their inverse lists.
const OWN_READ_PERMISSION = {
  Promotion: 'promotions.promotion.read',
  PromotionLine: 'promotions.promotion.read',
  StockInventoryCount: 'inventory.count.read',
  StockInventoryCountLine: 'inventory.count.read',
  WarrantyClaim: 'aftersales.claim.read',
  ClientCar: 'customers.profile.read',
};
// Inverse lists not exposed in GraphQL: they would hand out other users' data (FCM tokens and
// inbox notices, PL-18). Each user reads their own through the module (myNotifications).
const HIDDEN_BACK_RELATIONS = new Set(['User.userDevices', 'User.notificationLogs']);
// Sensitive read fields exposed as nullable in GraphQL so unauthorized callers receive `null`
// (RF-04) while keeping the underlying database column NOT NULL.
const SENSITIVE_NULLABLE_FIELDS = new Set([
  'Product.costUsd',
  'StockMove.unitCostUsd',
  'StockLayer.unitCostUsd',
  'PurchaseLine.unitCostUsd',
]);
const fullModel = loadModel();
const model = { ...fullModel, tables: fullModel.tables.filter((t) => !HIDDEN_TABLES.has(t.name)) };
const relations = buildRelations(fullModel).filter((r) => !HIDDEN_TABLES.has(r.fromTable) && !HIDDEN_TABLES.has(r.toTable));
const OUT = new URL('../../src/graphql/generated/', import.meta.url);
const RBAC_OUT = new URL('../../src/rbac/generated/', import.meta.url);
const HEADER = `// GENERATED FILE by scripts/dbml/to-graphql.mjs from docs/database/modelo-datos.dbml\n// Do not edit by hand: change the DBML and run pnpm db:generate\n`;

const SECTION_MODULES = {
  1: 'security',
  2: 'finance',
  3: 'vehicles',
  4: 'catalog',
  5: 'assistant',
  6: 'inventory',
  7: 'purchasing',
  8: 'sales',
  9: 'billing',
  10: 'warranty',
  11: 'hr',
};
const TABLE_MODULE_OVERRIDES = {
  Partner: 'partners',
  PriceList: 'pricing',
  PriceListRule: 'pricing',
  PriceListCustomerCategory: 'pricing',
  POS: 'pos',
  POSSession: 'pos',
  POSSessionLine: 'pos',
};
const ACTION_LABELS = {
  read: 'Leer',
  create: 'Crear',
  update: 'Actualizar',
  delete: 'Eliminar',
};
function moduleOf(table) {
  const mod = TABLE_MODULE_OVERRIDES[table.name] ?? SECTION_MODULES[table.section];
  if (!mod) throw new Error(`No RBAC module mapped for table ${table.name} (section: ${table.section})`);
  return mod;
}

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2').toLowerCase();
const delegateOf = (name) => name.charAt(0).toLowerCase() + name.slice(1); // Prisma rule: POS -> pOS
const str = (s) => JSON.stringify(s);

function gqlType(f) {
  if (f.isEnum) return { fn: f.typeName, ts: f.typeName };
  switch (f.typeName) {
    case 'bigint': return { fn: 'BigIntScalar', ts: 'bigint' };
    case 'int': case 'integer': case 'smallint': return { fn: 'Int', ts: 'number' };
    case 'varchar': case 'char': case 'text': case 'uuid': return { fn: 'String', ts: 'string' };
    case 'bool': case 'boolean': return { fn: 'Boolean', ts: 'boolean' };
    case 'timestamptz': case 'timestamp': case 'date': return { fn: 'GraphQLISODateTime', ts: 'Date' };
    case 'decimal': case 'numeric': return { fn: 'DecimalScalar', ts: 'string' };
    case 'jsonb': case 'json': return { fn: 'GraphQLJSON', ts: 'unknown' };
    case 'vector': case 'tsvector': return null; // not exposed
    default: throw new Error(`Unmapped type: ${f.rawType}`);
  }
}

const enumImports = (fields) => [...new Set(fields.filter((f) => f.isEnum).map((f) => f.typeName))];
const hasDefault = (f) => f.increment || !!f.default || (f.name === 'public_id' && f.typeName === 'uuid');
const isAudit = (f) => (f.name === 'created_at' || f.name === 'updated_at') && f.default?.value === 'now()';
const desc = (note) => (note ? `, description: ${str(note)}` : '');

// ---------- enums ----------
let enumsTs = HEADER + `import { registerEnumType } from '@nestjs/graphql';\nimport {\n${model.enums.map((e) => `  ${e.name},`).join('\n')}\n} from '../../generated/prisma/enums.js';\n\n`;
for (const e of model.enums) enumsTs += `registerEnumType(${e.name}, { name: ${str(e.name)} });\n`;
enumsTs += `\nexport {\n${model.enums.map((e) => `  ${e.name},`).join('\n')}\n};\n`;

// ---------- models ----------
const allEnums = model.enums.map((e) => e.name);
let modelsTs = HEADER + `import { Field, GraphQLISODateTime, Int, ObjectType } from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { BigIntScalar, DecimalScalar } from '../scalars.js';
import {\n${allEnums.map((e) => `  ${e},`).join('\n')}\n} from './enums.js';\n`;

for (const t of model.tables) {
  modelsTs += `\n@ObjectType(${str(t.name)}${t.note ? `, { description: ${str(t.note)} }` : ''})\nexport class ${t.name} {\n`;
  for (const f of t.fields) {
    const g = gqlType(f);
    if (!g) continue;
    const isNullable = !f.notNull || SENSITIVE_NULLABLE_FIELDS.has(`${t.name}.${f.prop}`);
    const nullable = isNullable ? ', nullable: true' : '';
    modelsTs += `  @Field(() => ${g.fn}, { name: ${str(f.prop)}${nullable}${desc(f.note)} })\n  ${f.prop}${isNullable ? '?' : '!'}: ${g.ts}${isNullable ? ' | null' : ''};\n\n`;
  }
  modelsTs = modelsTs.trimEnd() + '\n}\n';
}

// ---------- inputs ----------
let inputsTs = HEADER + `import { Field, GraphQLISODateTime, InputType, Int } from '@nestjs/graphql';
import { GraphQLJSON } from 'graphql-scalars';
import { BigIntScalar, DecimalScalar } from '../scalars.js';
import {\n${allEnums.map((e) => `  ${e},`).join('\n')}\n} from './enums.js';\n`;

const notCreatable = new Set();
for (const t of model.tables.filter((t) => !MODULE_OWNED.has(t.name))) {
  const writable = t.fields.filter((f) => gqlType(f) && !f.pk && !isAudit(f));
  if (t.fields.some((f) => !gqlType(f) && f.notNull && !hasDefault(f))) notCreatable.add(t.name);

  inputsTs += `\n@InputType(${str(`${t.name}CreateInput`)})\nexport class ${t.name}CreateInput {\n`;
  for (const f of writable) {
    const g = gqlType(f);
    const optional = !f.notNull || hasDefault(f);
    inputsTs += `  @Field(() => ${g.fn}, { name: ${str(f.prop)}${optional ? ', nullable: true' : ''}${desc(f.note)} })\n  ${f.prop}${optional ? '?' : '!'}: ${g.ts}${!f.notNull ? ' | null' : ''};\n\n`;
  }
  inputsTs = inputsTs.trimEnd() + '\n}\n';

  inputsTs += `\n@InputType(${str(`${t.name}UpdateInput`)})\nexport class ${t.name}UpdateInput {\n`;
  for (const f of writable.filter((f) => f.name !== 'public_id')) {
    const g = gqlType(f);
    inputsTs += `  @Field(() => ${g.fn}, { name: ${str(f.prop)}, nullable: true })\n  ${f.prop}?: ${g.ts}${!f.notNull ? ' | null' : ''};\n\n`;
  }
  inputsTs = inputsTs.trimEnd() + '\n}\n';

  inputsTs += `\n@InputType(${str(`${t.name}WhereInput`)}, { description: 'Equality filter; the given fields are combined with AND' })\nexport class ${t.name}WhereInput {\n`;
  for (const f of t.fields.filter((f) => gqlType(f) && !['jsonb', 'json'].includes(f.typeName))) {
    const g = gqlType(f);
    inputsTs += `  @Field(() => ${g.fn}, { name: ${str(f.prop)}, nullable: true })\n  ${f.prop}?: ${g.ts};\n\n`;
  }
  inputsTs = inputsTs.trimEnd() + '\n}\n';
}

// ---------- resolvers ----------
const queryNames = new Set();
const claim = (n) => {
  if (queryNames.has(n)) throw new Error(`Duplicate GraphQL name: ${n}`);
  queryNames.add(n);
  return n;
};

// Files are replaced in place (write to a temp file, then rename) and stale ones are removed at the end,
// so a running `nest start --watch` never sees a missing file. Unchanged files are not touched.
mkdirSync(new URL('resolvers/', OUT), { recursive: true });
const written = new Set();
function writeIfChanged(url, content) {
  if (existsSync(url) && readFileSync(url, 'utf8') === content) return;
  const tmp = new URL(`${url.href}.tmp`);
  writeFileSync(tmp, content);
  // On Windows a watcher reading the file makes rename fail for a moment: retry, then write in place.
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      renameSync(tmp, url);
      return;
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  rmSync(tmp, { force: true });
  writeFileSync(url, content);
}
const resolverIndex = [];
const rbacTree = new Map();
const generatedPermissions = [];
const generatedRules = [];
// Default rules for inverse relation fields (Partner.sales, User.auditLogs...): reading a list of rows
// of a table needs that table's read permission, like its root query. MANUAL_RULES may override them.
const generatedFieldRules = [];
const tableModule = new Map(model.tables.map((t) => [t.name, moduleOf(t)]));
const isAggregateList = (parent, child, field) =>
  AGGREGATE_LISTS.has(`${parent}.${field}`) ||
  (MODULE_OWNED.has(parent) && MODULE_OWNED.has(child) && tableModule.get(parent) === tableModule.get(child));

for (const t of model.tables) {
  const owned = MODULE_OWNED.has(t.name);
  const readOnly = READ_ONLY_CRUD.has(t.name);
  const mod = moduleOf(t);
  const entity = lcfirst(t.name);
  const canCreate = owned || !notCreatable.has(t.name);
  const actions = canCreate ? ['read', 'create', 'update', 'delete'] : ['read', 'update', 'delete'];

  if (OWN_PERMISSIONS.has(t.name) && !owned) {
    throw new Error(`${t.name} has its own permissions but is not module-owned`);
  }
  if (!OWN_PERMISSIONS.has(t.name)) {
    if (!rbacTree.has(mod)) rbacTree.set(mod, new Map());
    const entityMap = rbacTree.get(mod);
    if (!entityMap.has(entity)) entityMap.set(entity, {});
    for (const action of actions) {
      const code = `${mod}.${entity}.${action}`;
      entityMap.get(entity)[action] = code;
      generatedPermissions.push({ code, module: mod, description: `${ACTION_LABELS[action]} ${t.name}` });
    }
  }

  const one = lcfirst(t.name);
  const many = plural(lcfirst(t.name));
  const count = `${many}Count`;
  if (!owned) {
    [one, many, count].forEach(claim);
    generatedRules.push([`Query.${many}`, `P.${mod}.${entity}.read`]);
    generatedRules.push([`Query.${count}`, `P.${mod}.${entity}.read`]);
    generatedRules.push([`Query.${one}`, `P.${mod}.${entity}.read`]);
  }
  const del = delegateOf(t.name);
  const touch = t.fields.some((f) => f.name === 'updated_at');
  const outgoing = relations.filter((r) => r.fromTable === t.name);
  const incoming = relations.filter((r) => r.toTable === t.name && !HIDDEN_BACK_RELATIONS.has(`${t.name}.${r.back}`));
  const related = [...new Set([t.name, ...outgoing.map((r) => r.toTable), ...incoming.map((r) => r.fromTable)])];
  const propOf = (table, col) => model.tables.find((x) => x.name === table).fields.find((f) => f.name === col).prop;

  let ts = HEADER + `${owned
    ? `import { ${incoming.some((r) => !r.oneToOne) ? 'Args, Int, ' : ''}Parent, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
`
    : `import { Args, Int, ${readOnly ? '' : 'Mutation, '}Parent, Query, ResolveField, Resolver } from '@nestjs/graphql';
import { CrudService } from '../../crud.service.js';
import { BigIntScalar } from '../../scalars.js';
`}${owned ? '' : `import { ${readOnly ? '' : `${t.name}CreateInput, ${t.name}UpdateInput, `}${t.name}WhereInput } from '../inputs.js';
`}import { ${related.join(', ')} } from '../models.js';

${owned ? '// Relation fields only: queries and mutations live in a hand-written module.' : '// Protected by src/rbac/rules.ts (and src/rbac/generated/rules.ts).'}
@Resolver(() => ${t.name})
export class ${t.name}Resolver {
  constructor(private readonly crud: CrudService) {}
${owned ? '' : `
  @Query(() => [${t.name}], { name: ${str(many)} })
  ${many}(
    @Args('where', { type: () => ${t.name}WhereInput, nullable: true }) where?: ${t.name}WhereInput,
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true, description: 'Maximum 500; default 50' }) take?: number,
  ) {
    return this.crud.findMany(${str(del)}, { where, skip, take });
  }

  @Query(() => Int, { name: ${str(count)} })
  ${count}(@Args('where', { type: () => ${t.name}WhereInput, nullable: true }) where?: ${t.name}WhereInput) {
    return this.crud.count(${str(del)}, where);
  }

  @Query(() => ${t.name}, { name: ${str(one)}, nullable: true })
  ${one}(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.findById(${str(del)}, id);
  }
`}`;
  if (!owned && !readOnly && !notCreatable.has(t.name)) {
    const createOp = claim(`create${t.name}`);
    generatedRules.push([`Mutation.${createOp}`, `P.${mod}.${entity}.create`]);
    ts += `
  @Mutation(() => ${t.name}, { name: ${str(createOp)} })
  create${t.name}(@Args('data', { type: () => ${t.name}CreateInput }) data: ${t.name}CreateInput) {
    return this.crud.create(${str(del)}, data);
  }
`;
  }
  if (!owned && !readOnly) {
    const updateOp = claim(`update${t.name}`);
    const deleteOp = claim(`delete${t.name}`);
    generatedRules.push([`Mutation.${updateOp}`, `P.${mod}.${entity}.update`]);
    generatedRules.push([`Mutation.${deleteOp}`, `P.${mod}.${entity}.delete`]);
    ts += `
  @Mutation(() => ${t.name}, { name: ${str(updateOp)} })
  update${t.name}(
    @Args('id', { type: () => BigIntScalar }) id: bigint,
    @Args('data', { type: () => ${t.name}UpdateInput }) data: ${t.name}UpdateInput,
  ) {
    return this.crud.update(${str(del)}, id, data, ${touch});
  }

  @Mutation(() => ${t.name}, { name: ${str(deleteOp)} })
  delete${t.name}(@Args('id', { type: () => BigIntScalar }) id: bigint) {
    return this.crud.delete(${str(del)}, id);
  }
`;
  }

  for (const r of outgoing) {
    const fkProp = propOf(t.name, r.fk);
    const nullable = !t.fields.find((f) => f.name === r.fk).notNull;
    ts += `
  @ResolveField(${str(r.forward)}, () => ${r.toTable}${nullable ? ', { nullable: true }' : ''})
  ${r.forward}(@Parent() parent: ${t.name}) {
    return parent.${fkProp} == null ? null : this.crud.findById(${str(delegateOf(r.toTable))}, parent.${fkProp});
  }
`;
  }
  for (const r of incoming) {
    const fkProp = propOf(r.fromTable, r.fk);
    if (!isAggregateList(t.name, r.fromTable, r.back)) {
      const own = OWN_READ_PERMISSION[r.fromTable];
      if (OWN_PERMISSIONS.has(r.fromTable) && !own) throw new Error(`No read permission for ${r.fromTable} in OWN_READ_PERMISSION`);
      generatedFieldRules.push([`${t.name}.${r.back}`, own ? str(own) : `P.${tableModule.get(r.fromTable)}.${lcfirst(r.fromTable)}.read`]);
    }
    if (r.oneToOne) {
      ts += `
  @ResolveField(${str(r.back)}, () => ${r.fromTable}, { nullable: true })
  ${r.back}(@Parent() parent: ${t.name}) {
    return this.crud.findFirst(${str(delegateOf(r.fromTable))}, { ${fkProp}: parent.id });
  }
`;
    } else {
      ts += `
  @ResolveField(${str(r.back)}, () => [${r.fromTable}])
  ${r.back}(
    @Parent() parent: ${t.name},
    @Args('skip', { type: () => Int, nullable: true }) skip?: number,
    @Args('take', { type: () => Int, nullable: true }) take?: number,
  ) {
    return this.crud.findMany(${str(delegateOf(r.fromTable))}, { where: { ${fkProp}: parent.id }, skip, take });
  }
`;
    }
  }
  ts += '}\n';
  const file = `${kebab(t.name)}.resolver`;
  writeIfChanged(new URL(`resolvers/${file}.ts`, OUT), ts);
  written.add(`${file}.ts`);
  resolverIndex.push({ name: `${t.name}Resolver`, file });
}

const indexTs = HEADER + resolverIndex.map((r) => `import { ${r.name} } from './resolvers/${r.file}.js';`).join('\n') +
  `\n\nexport const GENERATED_RESOLVERS = [\n${resolverIndex.map((r) => `  ${r.name},`).join('\n')}\n];\n`;

writeIfChanged(new URL('enums.ts', OUT), enumsTs);
writeIfChanged(new URL('models.ts', OUT), modelsTs);
writeIfChanged(new URL('inputs.ts', OUT), inputsTs);
writeIfChanged(new URL('index.ts', OUT), indexTs);
// Only after index.ts stops importing them.
for (const name of readdirSync(new URL('resolvers/', OUT))) {
  if (!written.has(name)) rmSync(new URL(`resolvers/${name}`, OUT), { force: true });
}

mkdirSync(RBAC_OUT, { recursive: true });
const sortedModules = [...rbacTree.keys()].sort();
let permsTs = HEADER + `export interface PermissionSeedEntry {\n  readonly code: string;\n  readonly module: string;\n  readonly description: string;\n}\n\nexport const P = {\n`;
for (const mod of sortedModules) {
  permsTs += `  ${mod}: {\n`;
  const entities = [...rbacTree.get(mod).keys()].sort();
  for (const entity of entities) {
    const acts = rbacTree.get(mod).get(entity);
    permsTs += `    ${entity}: {\n`;
    for (const action of ['read', 'create', 'update', 'delete']) {
      if (acts[action]) permsTs += `      ${action}: ${str(acts[action])},\n`;
    }
    permsTs += `    },\n`;
  }
  permsTs += `  },\n`;
}
permsTs += `} as const;\n\nexport const GENERATED_PERMISSIONS: readonly PermissionSeedEntry[] = [\n`;
for (const entry of [...generatedPermissions].sort((a, b) => a.code.localeCompare(b.code))) {
  permsTs += `  { code: ${str(entry.code)}, module: ${str(entry.module)}, description: ${str(entry.description)} },\n`;
}
permsTs += `];\n`;

let rulesTs = HEADER + `import type { RuleMap } from '../rbac.types.js';\nimport { P } from './permissions.js';\n\nexport const GENERATED_RULES: RuleMap = {\n`;
for (const [coord, ref] of generatedRules) {
  rulesTs += `  ${str(coord)}: [${ref}],\n`;
}
rulesTs += `};\n\n/** Inverse relation fields: the child table's read permission unless MANUAL_RULES says otherwise. */\nexport const GENERATED_FIELD_RULES: RuleMap = {\n`;
for (const [coord, ref] of generatedFieldRules) {
  rulesTs += `  ${str(coord)}: [${ref}],\n`;
}
rulesTs += `};\n`;

writeIfChanged(new URL('permissions.ts', RBAC_OUT), permsTs);
writeIfChanged(new URL('rules.ts', RBAC_OUT), rulesTs);

console.log(`GraphQL: ${model.tables.length} types, ${resolverIndex.length} resolvers, ${relations.length * 2} relation fields; without create: ${[...notCreatable].join(', ') || 'none'}`);
console.log(`RBAC field rules: ${generatedFieldRules.length} inverse relation fields`);
console.log(`RBAC: ${generatedPermissions.length} permissions, ${generatedRules.length} generated rules across ${sortedModules.length} modules`);
