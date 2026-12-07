// Demo catalog for trying the public search (SE-01) on a development database.
// Idempotent: run it as often as needed; existing rows are found by their natural keys
// and updated, nothing is deleted. Record values are in Spanish, like the rest of the data.
//
//   pnpm db:seed
import 'dotenv/config';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type ProductFitmentType } from '../src/generated/prisma/client.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

/** Returns the existing row, or creates it. */
async function ensure<T>(find: () => Promise<T | null>, create: () => Promise<T>): Promise<T> {
  return (await find()) ?? create();
}

// --- Catalog definition -----------------------------------------------------

const ENGINES = [
  { code: '1ZZ-FE', manufacturer: 'Toyota', displacementL: '1.8', cylinders: 4, valveTrain: 'DOHC' },
  { code: '2ZR-FE', manufacturer: 'Toyota', displacementL: '1.8', cylinders: 4, valveTrain: 'DOHC' },
  { code: '1NZ-FE', manufacturer: 'Toyota', displacementL: '1.5', cylinders: 4, valveTrain: 'DOHC' },
  { code: '2NZ-FE', manufacturer: 'Toyota', displacementL: '1.3', cylinders: 4, valveTrain: 'DOHC' },
  { code: 'F16D3', manufacturer: 'GM Daewoo', displacementL: '1.6', cylinders: 4, valveTrain: 'DOHC' },
  { code: 'F18D3', manufacturer: 'GM Daewoo', displacementL: '1.8', cylinders: 4, valveTrain: 'DOHC' },
  { code: 'Rocam', manufacturer: 'Ford', displacementL: '1.6', cylinders: 4, valveTrain: 'SOHC' },
  { code: 'Sigma Ti-VCT', manufacturer: 'Ford', displacementL: '1.6', cylinders: 4, valveTrain: 'DOHC' },
] as const;
type EngineCode = (typeof ENGINES)[number]['code'];

const VEHICLES: Record<string, Record<string, Array<[number, number | null, EngineCode, string, string]>>> = {
  Toyota: {
    Corolla: [
      [2003, 2008, '1ZZ-FE', 'Sincrónico', 'XLi'],
      [2003, 2008, '1ZZ-FE', 'Automático', 'SEG'],
      [2009, 2014, '2ZR-FE', 'Sincrónico', 'XLi'],
      [2009, 2014, '2ZR-FE', 'Automático', 'GLi'],
    ],
    Yaris: [
      [2006, 2013, '1NZ-FE', 'Sincrónico', 'Sport'],
      [2006, 2013, '2NZ-FE', 'Sincrónico', 'Base'],
    ],
  },
  Chevrolet: {
    Aveo: [
      [2005, 2015, 'F16D3', 'Sincrónico', 'LS'],
      [2005, 2015, 'F16D3', 'Automático', 'LT'],
    ],
    Optra: [[2006, 2012, 'F18D3', 'Sincrónico', 'Design']],
  },
  Ford: {
    Fiesta: [
      [2004, 2011, 'Rocam', 'Sincrónico', 'Power'],
      [2012, null, 'Sigma Ti-VCT', 'Sincrónico', 'Move'],
    ],
  },
};

/** [slug, name, parent slug, determinant variable] */
const CATEGORIES: Array<[string, string, string | null, string | null]> = [
  ['motor', 'Motor', null, null],
  ['motor/filtros', 'Filtros', 'motor', null],
  ['motor/filtros/filtro-de-aceite', 'Filtro de aceite', 'motor/filtros', null],
  ['motor/filtros/filtro-de-aire', 'Filtro de aire', 'motor/filtros', null],
  ['motor/filtros/filtro-de-combustible', 'Filtro de combustible', 'motor/filtros', null],
  ['motor/encendido', 'Encendido', 'motor', null],
  ['motor/encendido/bujias', 'Bujías', 'motor/encendido', null],
  ['frenos', 'Frenos', null, null],
  ['frenos/pastillas', 'Pastillas de freno', 'frenos', 'Posición'],
  ['frenos/discos', 'Discos de freno', 'frenos', 'Posición'],
  ['suspension', 'Suspensión', null, null],
  ['suspension/amortiguadores', 'Amortiguadores', 'suspension', 'Posición'],
  ['lubricantes', 'Lubricantes', null, null],
  ['lubricantes/aceite-de-motor', 'Aceite de motor', 'lubricantes', null],
  ['electrico', 'Eléctrico', null, null],
  ['electrico/bombillos', 'Bombillos', 'electrico', null],
];

const SOURCES = [
  { key: 'denso', title: 'Catálogo Denso 2026', sourceType: 'SUPPLIER_CATALOG', version: '2026.1' },
  { key: 'toyota', title: 'Manual de partes Toyota', sourceType: 'OEM_MANUAL', version: '2025' },
  { key: 'wagner', title: 'Catálogo Wagner Frenos', sourceType: 'SUPPLIER_CATALOG', version: '2026' },
  { key: 'gabriel', title: 'Manual de equivalencias Gabriel', sourceType: 'SUPPLIER_CATALOG', version: '2026' },
] as const;
type SourceKey = (typeof SOURCES)[number]['key'];

/** A vehicle as [brand, model, yearFrom, engine, transmission]. */
type CarRef = [string, string, number, EngineCode, string];
type Fitment =
  | { engine: EngineCode; source: SourceKey }
  | { car: CarRef; position?: string; source: SourceKey };

interface ProductSeed {
  sku: string;
  oem: string;
  name: string;
  brand: string;
  category: string;
  unit: 'UND' | 'JGO' | 'LT';
  price: string;
  cost: string;
  qty: number;
  reserved?: number;
  fitmentType?: ProductFitmentType;
  specs?: Record<string, string>;
  description?: string;
  alternates?: Array<[code: string, brandReference: string, source: SourceKey]>;
  fits?: Fitment[];
}

const COROLLA_1 = (t: string): CarRef => ['Toyota', 'Corolla', 2003, '1ZZ-FE', t];
const COROLLA_2 = (t: string): CarRef => ['Toyota', 'Corolla', 2009, '2ZR-FE', t];
const AVEO = (t: string): CarRef => ['Chevrolet', 'Aveo', 2005, 'F16D3', t];
const onEngines = (source: SourceKey, ...engines: EngineCode[]): Fitment[] => engines.map((engine) => ({ engine, source }));
const onCars = (source: SourceKey, position: string | undefined, ...cars: CarRef[]): Fitment[] =>
  cars.map((car) => ({ car, position, source }));

const PRODUCTS: ProductSeed[] = [
  {
    sku: 'SEED-001', oem: '90915-YZZE1', name: 'Filtro de aceite Toyota', brand: 'Toyota',
    category: 'motor/filtros/filtro-de-aceite', unit: 'UND', price: '8.50', cost: '4.10', qty: 40,
    specs: { rosca: '3/4-16 UNF', altura: '65 mm' },
    alternates: [['PH4967', 'Fram', 'denso'], ['W 68/3', 'Mann', 'denso']],
    fits: onEngines('toyota', '1ZZ-FE', '2ZR-FE', '1NZ-FE', '2NZ-FE'),
  },
  {
    sku: 'SEED-002', oem: 'PH4967', name: 'Filtro de aceite Fram PH4967', brand: 'Fram',
    category: 'motor/filtros/filtro-de-aceite', unit: 'UND', price: '6.20', cost: '2.90', qty: 25,
    fits: onEngines('denso', '1ZZ-FE', '2ZR-FE', '1NZ-FE', '2NZ-FE'),
  },
  {
    sku: 'SEED-003', oem: '17801-0D011', name: 'Filtro de aire Toyota Corolla 1.8', brand: 'Toyota',
    category: 'motor/filtros/filtro-de-aire', unit: 'UND', price: '14.90', cost: '7.00', qty: 12,
    fits: onEngines('toyota', '1ZZ-FE'),
  },
  {
    sku: 'SEED-004', oem: '96950990', name: 'Filtro de aceite Chevrolet Aveo / Optra', brand: 'GM',
    category: 'motor/filtros/filtro-de-aceite', unit: 'UND', price: '7.80', cost: '3.60', qty: 30,
    alternates: [['PH5317', 'Fram', 'denso']],
    fits: onEngines('denso', 'F16D3', 'F18D3'),
  },
  {
    sku: 'SEED-005', oem: 'K16TT', name: 'Bujía Denso K16TT', brand: 'Denso',
    category: 'motor/encendido/bujias', unit: 'UND', price: '4.50', cost: '1.90', qty: 100,
    specs: { rosca: '14 mm', calibracion: '0.8 mm' },
    alternates: [['90919-01164', 'Toyota', 'denso']],
    fits: onEngines('denso', '1ZZ-FE', '1NZ-FE', '2NZ-FE'),
  },
  {
    sku: 'SEED-006', oem: '04465-02220', name: 'Pastillas de freno delanteras Toyota Corolla', brand: 'Toyota',
    category: 'frenos/pastillas', unit: 'JGO', price: '32.00', cost: '15.00', qty: 8,
    alternates: [['D923', 'Wagner', 'wagner']],
    fits: onCars('toyota', 'Delantero', COROLLA_1('Sincrónico'), COROLLA_1('Automático')),
  },
  {
    sku: 'SEED-007', oem: '04466-02070', name: 'Pastillas de freno traseras Toyota Corolla', brand: 'Toyota',
    category: 'frenos/pastillas', unit: 'JGO', price: '28.00', cost: '13.00', qty: 0,
    description: 'Sin existencia: aparece como agotado.',
    fits: onCars('toyota', 'Trasero', COROLLA_1('Sincrónico'), COROLLA_1('Automático')),
  },
  {
    sku: 'SEED-008', oem: 'MKD923', name: 'Pastillas delanteras Wagner ThermoQuiet', brand: 'Wagner',
    category: 'frenos/pastillas', unit: 'JGO', price: '24.50', cost: '11.20', qty: 15,
    fits: onCars('wagner', 'Delantero', COROLLA_1('Sincrónico'), COROLLA_1('Automático')),
  },
  {
    sku: 'SEED-009', oem: '43512-02170', name: 'Disco de freno delantero Toyota Corolla', brand: 'Toyota',
    category: 'frenos/discos', unit: 'UND', price: '45.00', cost: '21.00', qty: 6,
    fits: onCars('toyota', 'Delantero', COROLLA_1('Sincrónico'), COROLLA_1('Automático'), COROLLA_2('Sincrónico'), COROLLA_2('Automático')),
  },
  {
    sku: 'SEED-010', oem: '96534653', name: 'Pastillas de freno delanteras Chevrolet Aveo', brand: 'GM',
    category: 'frenos/pastillas', unit: 'JGO', price: '19.90', cost: '9.00', qty: 20,
    fits: onCars('wagner', 'Delantero', AVEO('Sincrónico'), AVEO('Automático')),
  },
  {
    sku: 'SEED-011', oem: '96549788', name: 'Disco de freno delantero Chevrolet Aveo', brand: 'GM',
    category: 'frenos/discos', unit: 'UND', price: '0', cost: '18.00', qty: 3,
    description: 'Sin precio registrado: se muestra "Solicitar cotización".',
    fits: onCars('wagner', 'Delantero', AVEO('Sincrónico'), AVEO('Automático')),
  },
  {
    sku: 'SEED-012', oem: 'G54119', name: 'Amortiguador delantero Gabriel Chevrolet Aveo', brand: 'Gabriel',
    category: 'suspension/amortiguadores', unit: 'UND', price: '38.00', cost: '17.50', qty: 4, reserved: 4,
    description: 'Toda la existencia está reservada: aparece como agotado.',
    fits: onCars('gabriel', 'Delantero', AVEO('Sincrónico')),
  },
  {
    sku: 'SEED-013', oem: 'G63540', name: 'Amortiguador trasero Gabriel Chevrolet Aveo', brand: 'Gabriel',
    category: 'suspension/amortiguadores', unit: 'UND', price: '33.00', cost: '15.00', qty: 6,
    fits: onCars('gabriel', 'Trasero', AVEO('Sincrónico'), AVEO('Automático')),
  },
  {
    sku: 'SEED-014', oem: 'HX3-15W40-1L', name: 'Aceite de motor 15W40 mineral 1 L', brand: 'Shell',
    category: 'lubricantes/aceite-de-motor', unit: 'LT', price: '9.50', cost: '5.20', qty: 60,
    fitmentType: 'UNIVERSAL', specs: { viscosidad: '15W40', volumen: '1 L' },
  },
  {
    sku: 'SEED-015', oem: 'HX3-20W50-1L', name: 'Aceite de motor 20W50 mineral 1 L', brand: 'Shell',
    category: 'lubricantes/aceite-de-motor', unit: 'LT', price: '9.00', cost: '5.00', qty: 45,
    fitmentType: 'UNIVERSAL', specs: { viscosidad: '20W50', volumen: '1 L' },
  },
  {
    sku: 'SEED-016', oem: '12342C1', name: 'Bombillo H4 12V 60/55W', brand: 'Philips',
    category: 'electrico/bombillos', unit: 'UND', price: '5.50', cost: '2.40', qty: 80,
    fitmentType: 'UNIVERSAL', specs: { tipo_bombillo: 'H4', voltaje: '12 V' },
  },
  {
    sku: 'SEED-017', oem: 'XS6E-6714-AA', name: 'Filtro de aceite Motorcraft Ford Fiesta', brand: 'Motorcraft',
    category: 'motor/filtros/filtro-de-aceite', unit: 'UND', price: '7.20', cost: '3.30', qty: 18,
    fits: onEngines('denso', 'Rocam', 'Sigma Ti-VCT'),
  },
  {
    sku: 'SEED-018', oem: '23300-21010', name: 'Filtro de combustible Toyota', brand: 'Toyota',
    category: 'motor/filtros/filtro-de-combustible', unit: 'UND', price: '18.00', cost: '8.50', qty: 5,
    description: 'Sin compatibilidades cargadas: se encuentra por código, no por vehículo.',
  },
];

/** Bidirectional equivalences, by SKU. */
const EQUIVALENCES: Array<[string, string, SourceKey]> = [
  ['SEED-001', 'SEED-002', 'denso'],
  ['SEED-006', 'SEED-008', 'wagner'],
];

const DEMO_PASSWORD = 'clave-de-prueba-1';

const PERMISSIONS = [
  { code: 'catalog.write', module: 'catalog', description: 'Crear, editar y eliminar marcas fabricantes, categorías, productos, códigos alternos, equivalencias y compatibilidades' },
  { code: 'price_list.write', module: 'price_lists', description: 'Crear, editar y eliminar listas de precios y sus reglas' },
] as const;

const ROLES = [
  { code: 'VENDEDOR', name: 'Vendedor', description: 'Consulta catálogo y precios sin permisos de modificación', permissions: [] as string[] },
  { code: 'CATALOGO', name: 'Catálogo', description: 'Administra marcas, categorías, productos y compatibilidades', permissions: ['catalog.write'] },
  { code: 'GERENTE', name: 'Gerente', description: 'Administra catálogo y listas de precios', permissions: ['catalog.write', 'price_list.write'] },
] as const;

const DEMO_USERS = [
  { username: 'cliente.demo', email: 'cliente.demo@example.test', fullName: 'Cliente Demo', roles: [] as string[] },
  { username: 'vendedor.demo', email: 'vendedor.demo@example.test', fullName: 'Vendedor Demo', roles: ['VENDEDOR'] },
  { username: 'catalogo.demo', email: 'catalogo.demo@example.test', fullName: 'Catálogo Demo', roles: ['CATALOGO'] },
  { username: 'gerente.demo', email: 'gerente.demo@example.test', fullName: 'Gerente Demo', roles: ['GERENTE'] },
] as const;

// --- Seeding ----------------------------------------------------------------

async function main() {
  const user = await prisma.user.upsert({
    where: { username: 'seed' },
    update: {},
    create: { username: 'seed', email: 'seed@karsys.local', fullName: 'Datos semilla' },
  });

  const permissions = new Map<string, bigint>();
  for (const p of PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permissions.set(p.code, perm.id);
  }

  const roles = new Map<string, bigint>();
  for (const r of ROLES) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, isActive: true },
      create: { code: r.code, name: r.name, description: r.description, isActive: true },
    });
    roles.set(r.code, role.id);
    for (const permCode of r.permissions) {
      const permissionId = permissions.get(permCode)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }

  const hasher = new PasswordHasher();
  const demoPasswordHash = await hasher.hash(DEMO_PASSWORD);
  for (const u of DEMO_USERS) {
    const demoUser = await prisma.user.upsert({
      where: { username: u.username },
      update: { email: u.email, fullName: u.fullName, isActive: true },
      create: { username: u.username, email: u.email, fullName: u.fullName, isActive: true },
    });
    await prisma.userSecurity.upsert({
      where: { userId: demoUser.id },
      update: { passwordHash: demoPasswordHash, failedAttempts: 0, lockedUntil: null },
      create: { userId: demoUser.id, passwordHash: demoPasswordHash },
    });
    const desiredRoleIds = u.roles.map((code) => roles.get(code)!);
    await prisma.userRole.deleteMany({
      where: { userId: demoUser.id, roleId: { notIn: desiredRoleIds } },
    });
    for (const roleId of desiredRoleIds) {
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: demoUser.id, roleId } },
        update: { assignedBy: user.id },
        create: { userId: demoUser.id, roleId, assignedBy: user.id },
      });
    }
  }

  const usd = await prisma.currency.upsert({
    where: { code: 'USD' },
    update: {},
    create: { code: 'USD', name: 'Dólar estadounidense', symbol: '$', isBase: true },
  });
  const ves = await prisma.currency.upsert({
    where: { code: 'VES' },
    update: {},
    create: { code: 'VES', name: 'Bolívar', symbol: 'Bs.', isBase: false },
  });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  await ensure(
    () => prisma.rate.findFirst({ where: { fromCurrencyId: usd.id, toCurrencyId: ves.id, effectiveDate: { lte: new Date() } } }),
    () =>
      prisma.rate.create({
        data: { fromCurrencyId: usd.id, toCurrencyId: ves.id, rateValue: '250.000000', effectiveDate: today, registeredBy: user.id },
      }),
  );

  const unitCategory = await ensure(
    () => prisma.categoryUnitMeasure.findFirst({ where: { name: 'Unidad' } }),
    () => prisma.categoryUnitMeasure.create({ data: { name: 'Unidad' } }),
  );
  const units: Record<string, bigint> = {};
  for (const [code, name, allowDecimals] of [['UND', 'Unidad', false], ['JGO', 'Juego', false], ['LT', 'Litro', true]] as const) {
    const unit = await prisma.unitMeasure.upsert({
      where: { code },
      update: {},
      create: { code, name, allowDecimals, type: 'BASE', categoryId: unitCategory.id },
    });
    units[code] = unit.id;
  }

  const sources = {} as Record<SourceKey, bigint>;
  for (const { key, ...s } of SOURCES) {
    const source = await ensure(
      () => prisma.technicalSource.findFirst({ where: { title: s.title, version: s.version } }),
      () =>
        prisma.technicalSource.create({
          data: { ...s, isActive: true, controlQueriesPassed: true, publishedBy: user.id, publishedAt: new Date(), uploadedBy: user.id },
        }),
    );
    sources[key] = source.id;
  }

  const engines = {} as Record<EngineCode, bigint>;
  for (const e of ENGINES) {
    const engine = await ensure(
      () => prisma.engine.findFirst({ where: { code: e.code, displacementL: e.displacementL, fuelType: 'GASOLINE' } }),
      () => prisma.engine.create({ data: { ...e, fuelType: 'GASOLINE' } }),
    );
    engines[e.code] = engine.id;
  }

  const cars = new Map<string, bigint>();
  const carKey = ([brand, model, yearFrom, engine, transmission]: CarRef) => `${brand}|${model}|${yearFrom}|${engine}|${transmission}`;
  for (const [brandName, models] of Object.entries(VEHICLES)) {
    const brand = await prisma.carBrand.upsert({ where: { name: brandName }, update: {}, create: { name: brandName } });
    for (const [modelName, variants] of Object.entries(models)) {
      const model = await ensure(
        () => prisma.carModel.findFirst({ where: { carBrandId: brand.id, name: modelName } }),
        () => prisma.carModel.create({ data: { carBrandId: brand.id, name: modelName } }),
      );
      for (const [yearFrom, yearTo, engineCode, transmission, versionTrim] of variants) {
        const data = { carModelId: model.id, yearFrom, yearTo, engineId: engines[engineCode], transmission, versionTrim };
        const car = await ensure(
          () => prisma.car.findFirst({ where: { carModelId: model.id, yearFrom, engineId: data.engineId, transmission, versionTrim } }),
          () => prisma.car.create({ data }),
        );
        cars.set(carKey([brandName, modelName, yearFrom, engineCode, transmission]), car.id);
      }
    }
  }

  const categories = new Map<string, bigint>();
  for (const [index, [slug, name, parentSlug, determinantVariableName]] of CATEGORIES.entries()) {
    const data = { name, parentId: parentSlug ? categories.get(parentSlug)! : null, determinantVariableName, sortOrder: index };
    const category = await prisma.productCategory.upsert({ where: { slug }, update: data, create: { slug, ...data } });
    categories.set(slug, category.id);
  }

  const manufacturerBrands = new Map<string, bigint>();
  for (const brandName of new Set(PRODUCTS.map((p) => p.brand))) {
    const mb = await prisma.manufacturerBrand.upsert({
      where: { name: brandName },
      update: {},
      create: { name: brandName },
    });
    manufacturerBrands.set(brandName, mb.id);
  }

  const products = new Map<string, bigint>();
  let compatibilities = 0;
  for (const p of PRODUCTS) {
    const data = {
      oemCode: p.oem,
      name: p.name,
      manufacturerBrandId: manufacturerBrands.get(p.brand)!,
      description: p.description ?? null,
      categoryId: categories.get(p.category)!,
      unitMeasureId: units[p.unit],
      fitmentType: p.fitmentType ?? 'SPECIFIC',
      technicalSpecs: p.specs,
      priceUsd: p.price,
      costUsd: p.cost,
      qtyAvailable: p.qty,
      qtyReserved: p.reserved ?? 0,
    };
    const product = await prisma.product.upsert({ where: { internalSku: p.sku }, update: data, create: { internalSku: p.sku, ...data } });
    products.set(p.sku, product.id);

    for (const [alternateCode, brandReference, source] of p.alternates ?? []) {
      await ensure(
        () => prisma.productAlternateCode.findFirst({ where: { productId: product.id, alternateCode, brandReference } }),
        () =>
          prisma.productAlternateCode.create({
            data: { productId: product.id, alternateCode, brandReference, technicalSourceId: sources[source], createdBy: user.id },
          }),
      );
    }

    for (const fit of p.fits ?? []) {
      const target =
        'engine' in fit
          ? { engineId: engines[fit.engine], carId: null }
          : { carId: cars.get(carKey(fit.car)) ?? fail(`Unknown car ${carKey(fit.car)}`), engineId: null };
      const determinantVariableValue = 'position' in fit ? (fit.position ?? null) : null;
      await ensure(
        () => prisma.productCompatibility.findFirst({ where: { productId: product.id, ...target, determinantVariableValue } }),
        () =>
          prisma.productCompatibility.create({
            data: { productId: product.id, ...target, determinantVariableValue, technicalSourceId: sources[fit.source], verifiedBy: user.id },
          }),
      );
      compatibilities++;
    }
  }

  for (const [a, b, source] of EQUIVALENCES) {
    const [productId, equivalentProductId] = [products.get(a)!, products.get(b)!];
    await ensure(
      () =>
        prisma.productEquivalence.findFirst({
          where: { OR: [{ productId, equivalentProductId }, { productId: equivalentProductId, equivalentProductId: productId }] },
        }),
      () =>
        prisma.productEquivalence.create({
          data: { productId, equivalentProductId, isBidirectional: true, technicalSourceId: sources[source], createdBy: user.id },
        }),
    );
  }

  console.log(
    `Seed done: ${Object.keys(VEHICLES).length} car brands, ${cars.size} cars, ${categories.size} categories, ` +
      `${manufacturerBrands.size} manufacturer brands, ${products.size} products, ${compatibilities} compatibilities, ` +
      `${EQUIVALENCES.length} equivalences, ${ROLES.length} roles, ${DEMO_USERS.length} demo users.`,
  );
  console.log('Category ids (for Bruno categoryId):');
  for (const slug of ['frenos', 'frenos/pastillas', 'frenos/discos', 'suspension/amortiguadores', 'motor/filtros']) {
    console.log(`  ${slug}: ${categories.get(slug)}`);
  }
  console.log('ManufacturerBrand ids (for Bruno manufacturerBrandId):');
  for (const [name, id] of manufacturerBrands) {
    console.log(`  ${name}: ${id}`);
  }
  console.log(`Demo users (password: ${DEMO_PASSWORD}):`);
  for (const u of DEMO_USERS) {
    console.log(`  ${u.username} (${u.roles.length ? u.roles.join(', ') : 'CLIENTE / sin roles'})`);
  }
}

function fail(message: string): never {
  throw new Error(message);
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
