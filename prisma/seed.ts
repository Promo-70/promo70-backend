// Demo catalog for trying the public search (SE-01) on a development database.
// Idempotent: run it as often as needed; existing rows are found by their natural keys
// and updated, nothing is deleted. Record values are in Spanish, like the rest of the data.
//
//   pnpm db:seed
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  PrismaClient,
  type ProductFitmentType,
  type TransmissionType,
} from '../src/generated/prisma/client.js';
import {
  GENERATED_PERMISSIONS,
  P,
  type PermissionSeedEntry,
} from '../src/rbac/generated/permissions.js';
import {
  PARAMETER_KEYS,
  PARAMETERS,
} from '../src/system-parameters/system-parameters.rules.js';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is not set');
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});

/** Returns the existing row, or creates it. */
async function ensure<T>(
  find: () => Promise<T | null>,
  create: () => Promise<T>,
): Promise<T> {
  return (await find()) ?? create();
}

// --- Catalog definition -----------------------------------------------------

const ENGINES = [
  {
    code: '1ZZ-FE',
    manufacturer: 'Toyota',
    displacementL: '1.8',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
  {
    code: '2ZR-FE',
    manufacturer: 'Toyota',
    displacementL: '1.8',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
  {
    code: '1NZ-FE',
    manufacturer: 'Toyota',
    displacementL: '1.5',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
  {
    code: '2NZ-FE',
    manufacturer: 'Toyota',
    displacementL: '1.3',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
  {
    code: 'F16D3',
    manufacturer: 'GM Daewoo',
    displacementL: '1.6',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
  {
    code: 'F18D3',
    manufacturer: 'GM Daewoo',
    displacementL: '1.8',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
  {
    code: 'Rocam',
    manufacturer: 'Ford',
    displacementL: '1.6',
    cylinders: 4,
    valveTrain: 'SOHC',
  },
  {
    code: 'Sigma Ti-VCT',
    manufacturer: 'Ford',
    displacementL: '1.6',
    cylinders: 4,
    valveTrain: 'DOHC',
  },
] as const;
type EngineCode = (typeof ENGINES)[number]['code'];

const VEHICLES: Record<
  string,
  Record<
    string,
    Array<[number, number | null, EngineCode, TransmissionType, string]>
  >
> = {
  Toyota: {
    Corolla: [
      [2003, 2008, '1ZZ-FE', 'MANUAL', 'XLi'],
      [2003, 2008, '1ZZ-FE', 'AUTOMATIC', 'SEG'],
      [2009, 2014, '2ZR-FE', 'MANUAL', 'XLi'],
      [2009, 2014, '2ZR-FE', 'AUTOMATIC', 'GLi'],
    ],
    Yaris: [
      [2006, 2013, '1NZ-FE', 'MANUAL', 'Sport'],
      [2006, 2013, '2NZ-FE', 'MANUAL', 'Base'],
    ],
  },
  Chevrolet: {
    Aveo: [
      [2005, 2015, 'F16D3', 'MANUAL', 'LS'],
      [2005, 2015, 'F16D3', 'AUTOMATIC', 'LT'],
    ],
    Optra: [[2006, 2012, 'F18D3', 'MANUAL', 'Design']],
  },
  Ford: {
    Fiesta: [
      [2004, 2011, 'Rocam', 'MANUAL', 'Power'],
      [2012, null, 'Sigma Ti-VCT', 'MANUAL', 'Move'],
    ],
  },
};

/** [slug, name, parent slug, determinant variable] */
const CATEGORIES: Array<[string, string, string | null, string | null]> = [
  ['motor', 'Motor', null, null],
  ['motor/filtros', 'Filtros', 'motor', null],
  ['motor/filtros/filtro-de-aceite', 'Filtro de aceite', 'motor/filtros', null],
  ['motor/filtros/filtro-de-aire', 'Filtro de aire', 'motor/filtros', null],
  [
    'motor/filtros/filtro-de-combustible',
    'Filtro de combustible',
    'motor/filtros',
    null,
  ],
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
  {
    key: 'denso',
    title: 'Catálogo Denso 2026',
    sourceType: 'SUPPLIER_CATALOG',
    version: '2026.1',
  },
  {
    key: 'toyota',
    title: 'Manual de partes Toyota',
    sourceType: 'OEM_MANUAL',
    version: '2025',
  },
  {
    key: 'wagner',
    title: 'Catálogo Wagner Frenos',
    sourceType: 'SUPPLIER_CATALOG',
    version: '2026',
  },
  {
    key: 'gabriel',
    title: 'Manual de equivalencias Gabriel',
    sourceType: 'SUPPLIER_CATALOG',
    version: '2026',
  },
] as const;
type SourceKey = (typeof SOURCES)[number]['key'];

/** A vehicle as [brand, model, yearFrom, engine, transmission]. */
type CarRef = [string, string, number, EngineCode, TransmissionType];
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

const COROLLA_1 = (t: TransmissionType): CarRef => [
  'Toyota',
  'Corolla',
  2003,
  '1ZZ-FE',
  t,
];
const COROLLA_2 = (t: TransmissionType): CarRef => [
  'Toyota',
  'Corolla',
  2009,
  '2ZR-FE',
  t,
];
const AVEO = (t: TransmissionType): CarRef => [
  'Chevrolet',
  'Aveo',
  2005,
  'F16D3',
  t,
];
const onEngines = (source: SourceKey, ...engines: EngineCode[]): Fitment[] =>
  engines.map((engine) => ({ engine, source }));
const onCars = (
  source: SourceKey,
  position: string | undefined,
  ...cars: CarRef[]
): Fitment[] => cars.map((car) => ({ car, position, source }));

const PRODUCTS: ProductSeed[] = [
  {
    sku: 'SEED-001',
    oem: '90915-YZZE1',
    name: 'Filtro de aceite Toyota',
    brand: 'Toyota',
    category: 'motor/filtros/filtro-de-aceite',
    unit: 'UND',
    price: '8.50',
    cost: '4.10',
    qty: 40,
    specs: { rosca: '3/4-16 UNF', altura: '65 mm' },
    alternates: [
      ['PH4967', 'Fram', 'denso'],
      ['W 68/3', 'Mann', 'denso'],
    ],
    fits: onEngines('toyota', '1ZZ-FE', '2ZR-FE', '1NZ-FE', '2NZ-FE'),
  },
  {
    sku: 'SEED-002',
    oem: 'PH4967',
    name: 'Filtro de aceite Fram PH4967',
    brand: 'Fram',
    category: 'motor/filtros/filtro-de-aceite',
    unit: 'UND',
    price: '6.20',
    cost: '2.90',
    qty: 25,
    fits: onEngines('denso', '1ZZ-FE', '2ZR-FE', '1NZ-FE', '2NZ-FE'),
  },
  {
    sku: 'SEED-003',
    oem: '17801-0D011',
    name: 'Filtro de aire Toyota Corolla 1.8',
    brand: 'Toyota',
    category: 'motor/filtros/filtro-de-aire',
    unit: 'UND',
    price: '14.90',
    cost: '7.00',
    qty: 12,
    fits: onEngines('toyota', '1ZZ-FE'),
  },
  {
    sku: 'SEED-004',
    oem: '96950990',
    name: 'Filtro de aceite Chevrolet Aveo / Optra',
    brand: 'GM',
    category: 'motor/filtros/filtro-de-aceite',
    unit: 'UND',
    price: '7.80',
    cost: '3.60',
    qty: 30,
    alternates: [['PH5317', 'Fram', 'denso']],
    fits: onEngines('denso', 'F16D3', 'F18D3'),
  },
  {
    sku: 'SEED-005',
    oem: 'K16TT',
    name: 'Bujía Denso K16TT',
    brand: 'Denso',
    category: 'motor/encendido/bujias',
    unit: 'UND',
    price: '4.50',
    cost: '1.90',
    qty: 100,
    specs: { rosca: '14 mm', calibracion: '0.8 mm' },
    alternates: [['90919-01164', 'Toyota', 'denso']],
    fits: onEngines('denso', '1ZZ-FE', '1NZ-FE', '2NZ-FE'),
  },
  {
    sku: 'SEED-006',
    oem: '04465-02220',
    name: 'Pastillas de freno delanteras Toyota Corolla',
    brand: 'Toyota',
    category: 'frenos/pastillas',
    unit: 'JGO',
    price: '32.00',
    cost: '15.00',
    qty: 8,
    alternates: [['D923', 'Wagner', 'wagner']],
    fits: onCars(
      'toyota',
      'Delantero',
      COROLLA_1('MANUAL'),
      COROLLA_1('AUTOMATIC'),
    ),
  },
  {
    sku: 'SEED-007',
    oem: '04466-02070',
    name: 'Pastillas de freno traseras Toyota Corolla',
    brand: 'Toyota',
    category: 'frenos/pastillas',
    unit: 'JGO',
    price: '28.00',
    cost: '13.00',
    qty: 0,
    description: 'Sin existencia: aparece como agotado.',
    fits: onCars(
      'toyota',
      'Trasero',
      COROLLA_1('MANUAL'),
      COROLLA_1('AUTOMATIC'),
    ),
  },
  {
    sku: 'SEED-008',
    oem: 'MKD923',
    name: 'Pastillas delanteras Wagner ThermoQuiet',
    brand: 'Wagner',
    category: 'frenos/pastillas',
    unit: 'JGO',
    price: '24.50',
    cost: '11.20',
    qty: 15,
    fits: onCars(
      'wagner',
      'Delantero',
      COROLLA_1('MANUAL'),
      COROLLA_1('AUTOMATIC'),
    ),
  },
  {
    sku: 'SEED-009',
    oem: '43512-02170',
    name: 'Disco de freno delantero Toyota Corolla',
    brand: 'Toyota',
    category: 'frenos/discos',
    unit: 'UND',
    price: '45.00',
    cost: '21.00',
    qty: 6,
    fits: onCars(
      'toyota',
      'Delantero',
      COROLLA_1('MANUAL'),
      COROLLA_1('AUTOMATIC'),
      COROLLA_2('MANUAL'),
      COROLLA_2('AUTOMATIC'),
    ),
  },
  {
    sku: 'SEED-010',
    oem: '96534653',
    name: 'Pastillas de freno delanteras Chevrolet Aveo',
    brand: 'GM',
    category: 'frenos/pastillas',
    unit: 'JGO',
    price: '19.90',
    cost: '9.00',
    qty: 20,
    fits: onCars('wagner', 'Delantero', AVEO('MANUAL'), AVEO('AUTOMATIC')),
  },
  {
    sku: 'SEED-011',
    oem: '96549788',
    name: 'Disco de freno delantero Chevrolet Aveo',
    brand: 'GM',
    category: 'frenos/discos',
    unit: 'UND',
    price: '0',
    cost: '18.00',
    qty: 3,
    description: 'Sin precio registrado: se muestra "Solicitar cotización".',
    fits: onCars('wagner', 'Delantero', AVEO('MANUAL'), AVEO('AUTOMATIC')),
  },
  {
    sku: 'SEED-012',
    oem: 'G54119',
    name: 'Amortiguador delantero Gabriel Chevrolet Aveo',
    brand: 'Gabriel',
    category: 'suspension/amortiguadores',
    unit: 'UND',
    price: '38.00',
    cost: '17.50',
    qty: 4,
    reserved: 4,
    description: 'Toda la existencia está reservada: aparece como agotado.',
    fits: onCars('gabriel', 'Delantero', AVEO('MANUAL')),
  },
  {
    sku: 'SEED-013',
    oem: 'G63540',
    name: 'Amortiguador trasero Gabriel Chevrolet Aveo',
    brand: 'Gabriel',
    category: 'suspension/amortiguadores',
    unit: 'UND',
    price: '33.00',
    cost: '15.00',
    qty: 6,
    fits: onCars('gabriel', 'Trasero', AVEO('MANUAL'), AVEO('AUTOMATIC')),
  },
  {
    sku: 'SEED-014',
    oem: 'HX3-15W40-1L',
    name: 'Aceite de motor 15W40 mineral 1 L',
    brand: 'Shell',
    category: 'lubricantes/aceite-de-motor',
    unit: 'LT',
    price: '9.50',
    cost: '5.20',
    qty: 60,
    fitmentType: 'UNIVERSAL',
    specs: { viscosidad: '15W40', volumen: '1 L' },
  },
  {
    sku: 'SEED-015',
    oem: 'HX3-20W50-1L',
    name: 'Aceite de motor 20W50 mineral 1 L',
    brand: 'Shell',
    category: 'lubricantes/aceite-de-motor',
    unit: 'LT',
    price: '9.00',
    cost: '5.00',
    qty: 45,
    fitmentType: 'UNIVERSAL',
    specs: { viscosidad: '20W50', volumen: '1 L' },
  },
  {
    sku: 'SEED-016',
    oem: '12342C1',
    name: 'Bombillo H4 12V 60/55W',
    brand: 'Philips',
    category: 'electrico/bombillos',
    unit: 'UND',
    price: '5.50',
    cost: '2.40',
    qty: 80,
    fitmentType: 'UNIVERSAL',
    specs: { tipo_bombillo: 'H4', voltaje: '12 V' },
  },
  {
    sku: 'SEED-017',
    oem: 'XS6E-6714-AA',
    name: 'Filtro de aceite Motorcraft Ford Fiesta',
    brand: 'Motorcraft',
    category: 'motor/filtros/filtro-de-aceite',
    unit: 'UND',
    price: '7.20',
    cost: '3.30',
    qty: 18,
    fits: onEngines('denso', 'Rocam', 'Sigma Ti-VCT'),
  },
  {
    sku: 'SEED-018',
    oem: '23300-21010',
    name: 'Filtro de combustible Toyota',
    brand: 'Toyota',
    category: 'motor/filtros/filtro-de-combustible',
    unit: 'UND',
    price: '18.00',
    cost: '8.50',
    qty: 5,
    description:
      'Sin compatibilidades cargadas: se encuentra por código, no por vehículo.',
  },
];

/** Bidirectional equivalences, by SKU. */
const EQUIVALENCES: Array<[string, string, SourceKey]> = [
  ['SEED-001', 'SEED-002', 'denso'],
  ['SEED-006', 'SEED-008', 'wagner'],
];

// --- Seeding ----------------------------------------------------------------

const EXTRA_PERMISSIONS: readonly PermissionSeedEntry[] = [
  { code: '*', module: 'system', description: 'Acceso total al sistema' },
  {
    code: '*.*.read',
    module: 'system',
    description: 'Lectura global en todos los módulos',
  },
  {
    code: 'rbac.manage',
    module: 'security',
    description: 'Administrar roles y permisos',
  },
  {
    code: 'audit.log.read',
    module: 'audit',
    description: 'Consultar el registro de auditoría inalterable',
  },
  {
    code: 'procedures.document.read',
    module: 'hr',
    description: 'Consultar procedimientos, casos técnicos y material de formación autorizados por rol',
  },
  {
    code: 'procedures.document.manage',
    module: 'hr',
    description: 'Administrar y publicar procedimientos y acceso por rol',
  },
  {
    code: 'procedures.document.publish',
    module: 'hr',
    description: 'Publicar y reemplazar versiones de procedimientos y guías',
  },
  {
    code: 'procedures.practice.record',
    module: 'hr',
    description: 'Registrar prácticas supervisadas de personal en formación',
  },
  {
    code: 'procedures.practice.read',
    module: 'hr',
    description: 'Consultar prácticas supervisadas de todo el personal',
  },
  {
    code: 'promotions.promotion.read',
    module: 'promotions',
    description: 'Consultar promociones en administración',
  },
  {
    code: 'promotions.promotion.create',
    module: 'promotions',
    description: 'Crear promociones',
  },
  {
    code: 'promotions.promotion.update',
    module: 'promotions',
    description: 'Editar, retirar y gestionar líneas de promociones',
  },
  {
    code: 'promotions.promotion.delete',
    module: 'promotions',
    description: 'Eliminar líneas de promociones',
  },
  {
    code: 'promotions.*',
    module: 'promotions',
    description: 'Administración completa de promociones',
  },
  {
    code: 'pricing.cost.read',
    module: 'pricing',
    description: 'Ver costos de productos',
  },
  {
    code: 'pricing.cost.update',
    module: 'pricing',
    description: 'Cambiar el costo de un producto',
  },
  {
    code: 'pricing.price.update',
    module: 'pricing',
    description: 'Cambiar el precio en USD de un producto',
  },
  {
    code: 'pricing.rate.read',
    module: 'pricing',
    description: 'Ver el historial de tasas',
  },
  {
    code: 'pricing.rate.register',
    module: 'pricing',
    description: 'Registrar la tasa oficial',
  },
  {
    code: 'pricing.rate.update',
    module: 'pricing',
    description: 'Corregir una tasa no usada',
  },
  {
    code: 'pricing.rate.delete',
    module: 'pricing',
    description: 'Borrar una tasa no usada',
  },
  {
    code: 'purchasing.suggestion.read',
    module: 'purchasing',
    description: 'Ver sugerencias de reposición',
  },
  {
    code: 'purchasing.order.read',
    module: 'purchasing',
    description: 'Ver órdenes de compra',
  },
  {
    code: 'purchasing.order.create',
    module: 'purchasing',
    description: 'Emitir órdenes de compra',
  },
  {
    code: 'purchasing.supplier.read',
    module: 'purchasing',
    description: 'Ver proveedores',
  },
  {
    code: 'purchasing.supplier.update',
    module: 'purchasing',
    description: 'Cambiar plazo y condiciones de un proveedor',
  },
  {
    code: 'purchasing.order.approve',
    module: 'purchasing',
    description:
      'Aprobar o rechazar órdenes de compra hasta PURCHASE_APPROVAL_LIMIT_USD',
  },
  {
    code: 'purchasing.order.approve.unlimited',
    module: 'purchasing',
    description:
      'Aprobar órdenes de compra por encima de PURCHASE_APPROVAL_LIMIT_USD',
  },
  {
    code: 'inventory.receipt.read',
    module: 'inventory',
    description: 'Ver recepciones y lo pendiente por recibir',
  },
  {
    code: 'inventory.receipt.create',
    module: 'inventory',
    description: 'Registrar recepciones de compra y devoluciones',
  },
  {
    code: 'inventory.count.read',
    module: 'inventory',
    description: 'Consultar conteos físicos y sus diferencias',
  },
  {
    code: 'inventory.count.create',
    module: 'inventory',
    description: 'Registrar conteos físicos por ubicación',
  },
  {
    code: 'inventory.adjustment.approve',
    module: 'inventory',
    description:
      'Aprobar o rechazar ajustes de inventario por conteo, merma o daño (supervisor)',
  },
  {
    code: 'assistant.query.read',
    module: 'assistant',
    description: 'Revisar las consultas hechas al asistente',
  },
  {
    code: 'partners.credit.update',
    module: 'partners',
    description:
      'Cambiar límite de crédito, condición de pago y lista de precios de un cliente',
  },
  {
    code: 'sales.quote.read',
    module: 'sales',
    description: 'Ver todas las cotizaciones',
  },
  {
    code: 'sales.quote.create',
    module: 'sales',
    description: 'Cotizar y convertir cotizaciones en nombre de un cliente',
  },
  {
    code: 'sales.order.read',
    module: 'sales',
    description: 'Ver ventas de mostrador, sus pagos y comprobantes',
  },
  {
    code: 'sales.order.create',
    module: 'sales',
    description: 'Armar órdenes de venta de mostrador',
  },
  {
    code: 'sales.order.cancel',
    module: 'sales',
    description:
      'Anular ventas confirmadas: reintegro de existencias y nota de crédito (supervisor)',
  },
  {
    code: 'sales.order.confirm',
    module: 'sales',
    description: 'Confirmar ventas de mostrador: salida de existencias y comprobante',
  },
  {
    code: 'sales.payment.create',
    module: 'sales',
    description: 'Registrar pagos en caja de ventas de mostrador',
  },
  {
    code: 'sales.priceList.override',
    module: 'sales',
    description: 'Elegir en cotizaciones y ventas de mostrador otra lista de precios compatible con el cliente',
  },
  {
    code: 'orders.order.read',
    module: 'orders',
    description: 'Ver todos los pedidos en línea y sus pagos reportados',
  },
  {
    code: 'orders.dispatch.read',
    module: 'orders',
    description: 'Ver la cola de despacho de pedidos',
  },
  {
    code: 'orders.dispatch.update',
    module: 'orders',
    description: 'Marcar pedidos como enviados o entregados',
  },
  {
    code: 'orders.order.cancel',
    module: 'orders',
    description: 'Cancelar pedidos en línea sin pago verificado, con motivo',
  },
  {
    code: 'imports.batch.read',
    module: 'imports',
    description: 'Ver cargas de importación y sus errores',
  },
  {
    code: 'imports.batch.create',
    module: 'imports',
    description: 'Cargar archivos de importación y descargar plantillas',
  },
  {
    code: 'imports.batch.approve',
    module: 'imports',
    description: 'Aprobar o rechazar cargas de importación',
  },
  {
    code: 'imports.products.create',
    module: 'imports',
    description: 'Importar productos',
  },
  {
    code: 'imports.cars.create',
    module: 'imports',
    description: 'Importar vehículos',
  },
  {
    code: 'imports.compatibilities.create',
    module: 'imports',
    description: 'Importar compatibilidades',
  },
  {
    code: 'imports.prices.create',
    module: 'imports',
    description: 'Importar precios',
  },
  {
    code: 'imports.partners.create',
    module: 'imports',
    description: 'Importar clientes y proveedores',
  },
  {
    code: 'imports.stock.create',
    module: 'imports',
    description: 'Importar existencias iniciales',
  },
  {
    code: 'catalog.technicalSource.upload',
    module: 'catalog',
    description: 'Cargar fuentes técnicas y ejecutar sus consultas de control',
  },
  {
    code: 'catalog.technicalSource.publish',
    module: 'catalog',
    description: 'Publicar fuentes técnicas para el asistente (RN-25)',
  },
  {
    code: 'catalog.*',
    module: 'catalog',
    description: 'Acceso total al módulo de catálogo',
  },
  {
    code: 'catalog.*.read',
    module: 'catalog',
    description: 'Lectura en el módulo de catálogo',
  },
  {
    code: 'pricing.*',
    module: 'pricing',
    description: 'Acceso total al módulo de precios',
  },
  {
    code: 'pricing.*.read',
    module: 'pricing',
    description: 'Lectura en el módulo de precios',
  },
  {
    code: 'sales.*',
    module: 'sales',
    description: 'Acceso total al módulo de ventas',
  },
  {
    code: 'purchasing.*',
    module: 'purchasing',
    description: 'Acceso total al módulo de compras',
  },
  {
    code: 'inventory.*',
    module: 'inventory',
    description: 'Acceso total al módulo de inventario',
  },
  ...(['read', 'create', 'update', 'delete'] as const).map((action) => ({
    code: `inventory.*.${action}`,
    module: 'inventory',
    description: `Acción ${action} sobre cualquier entidad de inventario`,
  })),
  {
    code: 'billing.*',
    module: 'billing',
    description: 'Acceso total al módulo de facturación y pagos',
  },
  {
    code: 'pos.*',
    module: 'pos',
    description: 'Acceso total al módulo de caja (POS)',
  },
  {
    code: 'partners.*',
    module: 'partners',
    description: 'Acceso total al módulo de clientes y proveedores',
  },
  {
    code: 'vehicles.*',
    module: 'vehicles',
    description: 'Acceso total al módulo de vehículos',
  },
  {
    code: 'vehicles.*.read',
    module: 'vehicles',
    description: 'Lectura en el módulo de vehículos',
  },
  {
    code: 'warranty.*',
    module: 'warranty',
    description: 'Acceso total al módulo de garantías',
  },
  {
    code: 'finance.*',
    module: 'finance',
    description: 'Acceso total al módulo financiero',
  },
  {
    code: 'hr.*',
    module: 'hr',
    description: 'Acceso total al módulo de talento humano',
  },
  {
    code: 'assistant.*',
    module: 'assistant',
    description: 'Acceso total al módulo de asistente',
  },
  // Offline sync queue (PL-01)
  {
    code: 'sync.operation.submit',
    module: 'sync',
    description: 'Enviar operaciones registradas sin conexión',
  },
  {
    code: 'sync.operation.read',
    module: 'sync',
    description: 'Consultar operaciones de sincronización offline',
  },
  {
    code: 'sync.operation.review',
    module: 'sync',
    description: 'Revisar y resolver conflictos de sincronización offline',
  },
  {
    code: 'sync.*',
    module: 'sync',
    description: 'Acceso total al módulo de sincronización offline',
  },
  // Credit rules (AF-01)
  {
    code: 'credit.limit.update',
    module: 'credit',
    description: 'Asignar y modificar límite de crédito y términos de pago de clientes',
  },
  {
    code: 'credit.limit.override',
    module: 'credit',
    description: 'Autorizar ampliación o rechazo de crédito al superar el límite',
  },
  {
    code: 'credit.status.read',
    module: 'credit',
    description: 'Consultar el estado de crédito de clientes',
  },
  {
    code: 'credit.*',
    module: 'credit',
    description: 'Acceso total al módulo de crédito',
  },
  // Payments (AF-02/AF-03/AF-04). The customer's own credit account, payment reports and receipt need
  // no permission (customers have no role, like myOrders): ownership is checked in the services.
  {
    code: 'payments.payment.read',
    module: 'payments',
    description: 'Consultar pagos reportados y verificados',
  },
  {
    code: 'payments.payment.verify',
    module: 'payments',
    description: 'Verificar e imputar pagos reportados',
  },
  {
    code: 'payments.payment.reject',
    module: 'payments',
    description: 'Rechazar pagos reportados con motivo',
  },
  {
    code: 'payments.receipt.extract',
    module: 'payments',
    description: 'Extraer datos sugeridos de comprobantes de pago con IA',
  },
  {
    code: 'payments.*',
    module: 'payments',
    description: 'Acceso total al módulo de pagos',
  },
  // Cash closing (AF-05)
  {
    code: 'cashclosing.session.close',
    module: 'cashclosing',
    description: 'Iniciar y confirmar el cierre de sesiones de caja',
  },
  {
    code: 'cashclosing.difference.authorize',
    module: 'cashclosing',
    description: 'Autorizar diferencias de cierre de caja sobre la tolerancia',
  },
  {
    code: 'cashclosing.report.read',
    module: 'cashclosing',
    description: 'Consultar reportes de cierre de caja',
  },
  {
    code: 'cashclosing.pos.manage',
    module: 'cashclosing',
    description: 'Crear y modificar cajas (POS)',
  },
  {
    code: 'cashclosing.*',
    module: 'cashclosing',
    description: 'Acceso total al módulo de cierre de caja',
  },
  // Period reports & customer receipt (AF-06)
  {
    code: 'reports.purchases.read',
    module: 'reports',
    description: 'Consultar reportes administrativos de compras',
  },
  {
    code: 'reports.stock.read',
    module: 'reports',
    description: 'Consultar reportes administrativos de existencias',
  },
  {
    code: 'reports.sales.read',
    module: 'reports',
    description: 'Consultar reportes administrativos de ventas',
  },
  {
    code: 'reports.cash.read',
    module: 'reports',
    description: 'Consultar reportes administrativos de caja',
  },
  {
    code: 'reports.*',
    module: 'reports',
    description: 'Acceso total al módulo de reportes administrativos',
  },
  // After-sales / warranty claims (SC-01, SC-02)
  {
    code: 'aftersales.claim.create',
    module: 'aftersales',
    description: 'Abrir expedientes de garantía o devolución en nombre de clientes',
  },
  {
    code: 'aftersales.claim.read',
    module: 'aftersales',
    description: 'Consultar todos los expedientes de garantía y postventa',
  },
  {
    code: 'aftersales.claim.receive',
    module: 'aftersales',
    description: 'Recibir piezas en custodia por reclamo de garantía o devolución',
  },
  {
    code: 'aftersales.claim.evaluate',
    module: 'aftersales',
    description: 'Registrar la causa técnica comprobada de un expediente de postventa',
  },
  {
    code: 'aftersales.claim.resolve',
    module: 'aftersales',
    description: 'Aprobar o rechazar expedientes de postventa y emitir notas de crédito',
  },
  {
    code: 'aftersales.*',
    module: 'aftersales',
    description: 'Acceso total al módulo de postventa y garantías',
  },
  // Customer profile & vehicles (SC-04)
  {
    code: 'customers.profile.read',
    module: 'customers',
    description: 'Consultar la ficha consolidada, vehículos e historial de clientes',
  },
  {
    code: 'customers.*',
    module: 'customers',
    description: 'Acceso total al módulo de ficha de clientes',
  },
];

const BASE_ROLES: ReadonlyArray<{
  code: string;
  name: string;
  description: string;
  permissions: readonly string[];
}> = [
  {
    code: 'ADMIN',
    name: 'Administrador',
    description: 'Acceso completo al sistema',
    permissions: ['*'],
  },
  {
    code: 'GERENTE',
    name: 'Gerente',
    description:
      'Gestión operativa y lectura global sin administración de seguridad',
    permissions: [
      '*.*.read',
      'audit.log.read',
      'catalog.*',
      'pricing.*',
      'pricing.cost.read',
      P.security.systemParameter.update,
      'sales.*',
      'purchasing.*',
      'inventory.*',
      'billing.*',
      'pos.*',
      'partners.*',
      'vehicles.*',
      'warranty.*',
      'finance.*',
      'hr.*',
      'assistant.*',
      // Imports (PL-19): approves every type and loads partners
      'imports.batch.read',
      'imports.batch.create',
      'imports.batch.approve',
      'imports.partners.create',
      'promotions.*',
      // Order fulfillment (GC-07) and cancellation (GC-09)
      'orders.dispatch.update',
      'orders.order.cancel',
      // Offline sync queue (PL-01)
      'sync.*',
      // Credit rules (AF-01)
      'credit.*',
      // Payments (AF-02)
      'payments.*',
      // Cash closing (AF-05)
      'cashclosing.*',
      // Reports (AF-06)
      'reports.*',
      // After-sales (SC-01, SC-02)
      'aftersales.*',
      // Customer profiles (SC-04)
      'customers.*',
      // Procedures & training (TH-01 / TH-02)
      'procedures.document.read',
      'procedures.document.manage',
      'procedures.document.publish',
      'procedures.practice.record',
      'procedures.practice.read',
    ],
  },
  {
    code: 'VENDEDOR',
    name: 'Vendedor',
    description: 'Atención comercial, consulta de catálogo y gestión de ventas',
    permissions: [
      'catalog.*.read',
      P.pricing.priceList.read,
      P.pricing.priceListRule.read,
      'vehicles.*.read',
      P.inventory.stockQuant.read,
      P.inventory.stockReservation.read,
      P.inventory.stockReservation.create,
      P.inventory.stockReservation.update,
      P.partners.partner.read,
      P.partners.partner.create,
      P.partners.partner.update,
      // Quotations (GC-04): for any customer
      'sales.quote.read',
      'sales.quote.create',
      // Counter sales (GC-03): builds the order; the cashier collects and confirms
      'sales.order.read',
      'sales.order.create',
      // Online orders (GC-05)
      'orders.order.read',
      P.sales.sale.read,
      P.sales.sale.create,
      P.sales.sale.update,
      P.sales.saleLine.read,
      P.sales.saleLine.create,
      P.sales.saleLine.update,
      P.sales.saleLine.delete,
      'promotions.promotion.read',
      'aftersales.claim.read',
      'aftersales.claim.create',
      'customers.profile.read',
      P.assistant.assistantQuery.read,
      P.assistant.assistantQuery.create,
      P.finance.currency.read,
      P.finance.rate.read,
      P.finance.paymentMethod.read,
      P.finance.paymentTerm.read,
      P.finance.tax.read,
      // Offline sync queue (PL-01)
      'sync.operation.submit',
      'procedures.document.read',
      'credit.status.read',
    ],
  },
  {
    code: 'CATALOGO',
    name: 'Catálogo',
    description: 'Administración técnica de productos, vehículos y asistente',
    permissions: [
      'catalog.*',
      'vehicles.*',
      'assistant.*',
      // Imports (PL-19): catalog templates, approved by someone with imports.batch.approve
      'imports.batch.read',
      'imports.batch.create',
      'imports.products.create',
      'imports.cars.create',
      'imports.compatibilities.create',
      'imports.prices.create',
      'procedures.document.read',
      'promotions.promotion.read',
      'promotions.promotion.create',
      'promotions.promotion.update',
    ],
  },
  {
    code: 'CAJERO',
    name: 'Cajero',
    description: 'Operación de caja, cobros y facturación',
    permissions: [
      'pos.*',
      'billing.*',
      // Counter sales (GC-03): collects payments and confirms
      'sales.order.read',
      'sales.order.confirm',
      'sales.payment.create',
      // Catalog lookup at the till (SE-03): reading only
      P.catalog.product.read,
      P.catalog.productCategory.read,
      'orders.order.read',
      P.sales.sale.read,
      P.sales.saleLine.read,
      P.partners.partner.read,
      'customers.profile.read',
      P.finance.currency.read,
      P.finance.rate.read,
      P.finance.paymentMethod.read,
      P.finance.paymentTerm.read,
      P.finance.tax.read,
      P.pricing.priceList.read,
      P.pricing.priceListRule.read,
      'procedures.document.read',
      'credit.status.read',
      'payments.payment.read',
      'payments.receipt.extract',
      'cashclosing.session.close',
    ],
  },
  {
    code: 'ALMACENISTA',
    name: 'Almacenista',
    description: 'Control de inventario, recepciones y despachos',
    permissions: [
      // Every inventory action except approving adjustments (SE-08: GERENTE)
      'inventory.*.read',
      'inventory.*.create',
      'inventory.*.update',
      'inventory.*.delete',
      // Order fulfillment (GC-07)
      'orders.dispatch.read',
      'orders.dispatch.update',
      // Imports (PL-19): initial stock only
      'imports.batch.read',
      'imports.batch.create',
      'imports.stock.create',
      P.purchasing.purchase.read,
      P.purchasing.purchaseLine.read,
      'purchasing.suggestion.read',
      'purchasing.order.read',
      'purchasing.supplier.read',
      'catalog.*.read',
      'vehicles.*.read',
      'orders.order.read',
      P.sales.sale.read,
      P.sales.saleLine.read,
      // After-sales custody receipt (SC-02)
      'aftersales.claim.read',
      'aftersales.claim.receive',
      // Offline sync queue (PL-01)
      'sync.operation.submit',
      'procedures.document.read',
    ],
  },
];

/** [role, permission] grants that BASE_ROLES no longer has. */
const REVOKED_BASE_GRANTS: ReadonlyArray<readonly [string, string]> = [
  // SE-08: approving inventory adjustments is for a supervisor, not the one who counts.
  ['ALMACENISTA', 'inventory.*'],
];

async function main() {
  const user = await prisma.user.upsert({
    where: { username: 'seed' },
    update: {},
    create: {
      username: 'seed',
      email: 'seed@karsys.local',
      fullName: 'Datos semilla',
    },
  });
  // Signs the automatic BCV rate sync (src/pricing). No password and no roles: it cannot sign in.
  await prisma.user.upsert({
    where: { username: 'sistema' },
    update: {},
    create: {
      username: 'sistema',
      email: 'sistema@karsys.local',
      fullName: 'Procesos automáticos',
    },
  });

  // Business parameters (PL-17): only missing keys are inserted, so values changed by users are kept.
  // Type and description follow the catalog in src/system-parameters.
  for (const key of PARAMETER_KEYS) {
    const { dataType, description, initial } = PARAMETERS[key];
    await prisma.systemParameter.upsert({
      where: { paramKey: key },
      update: { dataType, description },
      create: { paramKey: key, paramValue: initial, dataType, description },
    });
  }

  const allPermissions = [...EXTRA_PERMISSIONS, ...GENERATED_PERMISSIONS];
  const permissionIds = new Map<string, bigint>();
  for (const entry of allPermissions) {
    const permission = await prisma.permission.upsert({
      where: { code: entry.code },
      update: { module: entry.module, description: entry.description },
      create: {
        code: entry.code,
        module: entry.module,
        description: entry.description,
      },
    });
    permissionIds.set(entry.code, permission.id);
  }

  for (const r of BASE_ROLES) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, isActive: true },
      create: {
        code: r.code,
        name: r.name,
        description: r.description,
        isActive: true,
      },
    });
    const desiredPermissionIds = r.permissions.map((code) => {
      const id = permissionIds.get(code);
      if (id == null) fail(`Unknown permission code in BASE_ROLES: ${code}`);
      return id;
    });
    // Only adds the base grants: permissions an admin granted with grantPermission survive a re-run.
    for (const permissionId of desiredPermissionIds) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }
  // Base grants replaced by narrower ones: removed from databases seeded before the change.
  for (const [roleCode, code] of REVOKED_BASE_GRANTS) {
    const permissionId = permissionIds.get(code);
    if (permissionId == null) continue;
    await prisma.rolePermission.deleteMany({
      where: { role: { code: roleCode }, permissionId },
    });
  }

  const usd = await prisma.currency.upsert({
    where: { code: 'USD' },
    update: {},
    create: {
      code: 'USD',
      name: 'Dólar estadounidense',
      symbol: '$',
      isBase: true,
    },
  });
  const ves = await prisma.currency.upsert({
    where: { code: 'VES' },
    update: {},
    create: { code: 'VES', name: 'Bolívar', symbol: 'Bs.', isBase: false },
  });
  // Payment methods (RN-06: electronic ones need the reference). GC-05 reports payments with them.
  for (const [code, name, currencyId, requiresReference] of [
    ['CASH_USD', 'Efectivo dólares', usd.id, false],
    ['CASH_VES', 'Efectivo bolívares', ves.id, false],
    ['ZELLE', 'Zelle', usd.id, true],
    ['PAGO_MOVIL', 'Pago móvil', ves.id, true],
    ['TRANSFER_VES', 'Transferencia en bolívares', ves.id, true],
    ['POS_CARD', 'Punto de venta', ves.id, true],
  ] as const) {
    await prisma.paymentMethod.upsert({
      where: { code },
      update: {},
      create: { code, name, currencyId, requiresReference },
    });
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  await ensure(
    () =>
      prisma.rate.findFirst({
        where: {
          fromCurrencyId: usd.id,
          toCurrencyId: ves.id,
          effectiveDate: { lte: new Date() },
        },
      }),
    () =>
      prisma.rate.create({
        data: {
          fromCurrencyId: usd.id,
          toCurrencyId: ves.id,
          rateValue: '250.000000',
          effectiveDate: today,
          registeredBy: user.id,
        },
      }),
  );

  const unitCategory = await ensure(
    () => prisma.categoryUnitMeasure.findFirst({ where: { name: 'Unidad' } }),
    () => prisma.categoryUnitMeasure.create({ data: { name: 'Unidad' } }),
  );
  const units: Record<string, bigint> = {};
  for (const [code, name, allowDecimals] of [
    ['UND', 'Unidad', false],
    ['JGO', 'Juego', false],
    ['LT', 'Litro', true],
  ] as const) {
    const unit = await prisma.unitMeasure.upsert({
      where: { code },
      update: {},
      create: {
        code,
        name,
        allowDecimals,
        type: 'BASE',
        categoryId: unitCategory.id,
      },
    });
    units[code] = unit.id;
  }

  const sources = {} as Record<SourceKey, bigint>;
  for (const { key, ...s } of SOURCES) {
    const source = await ensure(
      () =>
        prisma.technicalSource.findFirst({
          where: { title: s.title, version: s.version },
        }),
      () =>
        prisma.technicalSource.create({
          data: {
            ...s,
            isActive: true,
            controlQueriesPassed: true,
            publishedBy: user.id,
            publishedAt: new Date(),
            uploadedBy: user.id,
          },
        }),
    );
    sources[key] = source.id;
  }

  const engines = {} as Record<EngineCode, bigint>;
  for (const e of ENGINES) {
    const engine = await ensure(
      () =>
        prisma.engine.findFirst({
          where: {
            code: e.code,
            displacementL: e.displacementL,
            fuelType: 'GASOLINE',
          },
        }),
      () => prisma.engine.create({ data: { ...e, fuelType: 'GASOLINE' } }),
    );
    engines[e.code] = engine.id;
  }

  const cars = new Map<string, bigint>();
  const carKey = ([brand, model, yearFrom, engine, transmission]: CarRef) =>
    `${brand}|${model}|${yearFrom}|${engine}|${transmission}`;
  for (const [brandName, models] of Object.entries(VEHICLES)) {
    const brand = await prisma.carBrand.upsert({
      where: { name: brandName },
      update: {},
      create: { name: brandName },
    });
    for (const [modelName, variants] of Object.entries(models)) {
      const model = await ensure(
        () =>
          prisma.carModel.findFirst({
            where: { carBrandId: brand.id, name: modelName },
          }),
        () =>
          prisma.carModel.create({
            data: { carBrandId: brand.id, name: modelName },
          }),
      );
      for (const [
        yearFrom,
        yearTo,
        engineCode,
        transmission,
        versionTrim,
      ] of variants) {
        const data = {
          carModelId: model.id,
          yearFrom,
          yearTo,
          engineId: engines[engineCode],
          transmission,
          versionTrim,
        };
        const car = await ensure(
          () =>
            prisma.car.findFirst({
              where: {
                carModelId: model.id,
                yearFrom,
                engineId: data.engineId,
                transmission,
                versionTrim,
              },
            }),
          () => prisma.car.create({ data }),
        );
        cars.set(
          carKey([brandName, modelName, yearFrom, engineCode, transmission]),
          car.id,
        );
      }
    }
  }

  const categories = new Map<string, bigint>();
  for (const [
    index,
    [slug, name, parentSlug, determinantVariableName],
  ] of CATEGORIES.entries()) {
    const data = {
      name,
      parentId: parentSlug ? categories.get(parentSlug)! : null,
      determinantVariableName,
      sortOrder: index,
    };
    const category = await prisma.productCategory.upsert({
      where: { slug },
      update: data,
      create: { slug, ...data },
    });
    categories.set(slug, category.id);
  }

  const products = new Map<string, bigint>();
  let compatibilities = 0;
  const manufacturers = new Map<string, bigint>();
  for (const name of new Set(PRODUCTS.map((p) => p.brand))) {
    const manufacturer = await prisma.manufacturer.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    manufacturers.set(name, manufacturer.id);
  }
  for (const p of PRODUCTS) {
    const data = {
      oemCode: p.oem,
      name: p.name,
      manufacturerId: manufacturers.get(p.brand)!,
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
    const product = await prisma.product.upsert({
      where: { internalSku: p.sku },
      update: data,
      create: { internalSku: p.sku, ...data },
    });
    products.set(p.sku, product.id);

    for (const [alternateCode, brandReference, source] of p.alternates ?? []) {
      await ensure(
        () =>
          prisma.productAlternateCode.findFirst({
            where: { productId: product.id, alternateCode, brandReference },
          }),
        () =>
          prisma.productAlternateCode.create({
            data: {
              productId: product.id,
              alternateCode,
              brandReference,
              technicalSourceId: sources[source],
              createdBy: user.id,
            },
          }),
      );
    }

    for (const fit of p.fits ?? []) {
      const target =
        'engine' in fit
          ? { engineId: engines[fit.engine], carId: null }
          : {
              carId:
                cars.get(carKey(fit.car)) ??
                fail(`Unknown car ${carKey(fit.car)}`),
              engineId: null,
            };
      const determinantVariableValue =
        'position' in fit ? (fit.position ?? null) : null;
      await ensure(
        () =>
          prisma.productCompatibility.findFirst({
            where: {
              productId: product.id,
              ...target,
              determinantVariableValue,
            },
          }),
        () =>
          prisma.productCompatibility.create({
            data: {
              productId: product.id,
              ...target,
              determinantVariableValue,
              technicalSourceId: sources[fit.source],
              verifiedBy: user.id,
            },
          }),
      );
      compatibilities++;
    }
  }

  for (const [a, b, source] of EQUIVALENCES) {
    const [productId, equivalentProductId] = [
      products.get(a)!,
      products.get(b)!,
    ];
    await ensure(
      () =>
        prisma.productEquivalence.findFirst({
          where: {
            OR: [
              { productId, equivalentProductId },
              {
                productId: equivalentProductId,
                equivalentProductId: productId,
              },
            ],
          },
        }),
      () =>
        prisma.productEquivalence.create({
          data: {
            productId,
            equivalentProductId,
            isBidirectional: true,
            technicalSourceId: sources[source],
            createdBy: user.id,
          },
        }),
    );
  }

  console.log(
    `Seed done: ${Object.keys(VEHICLES).length} brands, ${cars.size} cars, ${categories.size} categories, ` +
      `${products.size} products, ${compatibilities} compatibilities, ${EQUIVALENCES.length} equivalences.`,
  );
  console.log('Category ids (for Bruno categoryId):');
  for (const slug of [
    'frenos',
    'frenos/pastillas',
    'frenos/discos',
    'suspension/amortiguadores',
    'motor/filtros',
  ]) {
    console.log(`  ${slug}: ${categories.get(slug)}`);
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
