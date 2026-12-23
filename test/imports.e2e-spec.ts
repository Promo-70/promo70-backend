import { PasswordHasher } from '@nestjs/authentication';
import type { INestApplication } from '@nestjs/common';
import { InMemoryDisk, STORAGE_MODULE_OPTIONS } from '@nestjs/storage';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import {
  SOURCE_DISK,
  SOURCE_SIGNER_DISK,
} from './../src/storage/storage.options.js';
import { registerVerifiedUser, deleteUsersWithPartners } from './helpers/auth-e2e.helper.js';

// PL-19 phase 1: PRODUCTS template imports against the Dev database, with files in memory.
describe('Imports (e2e, PL-19)', { timeout: 120_000 }, () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const s = `pl19${Date.now().toString(36)}`;
  const SKU = s.toUpperCase();
  const tokens = { catalogo: '', gerente: '', vendedor: '' };
  const refs = { slug: '', unit: '', maker: `${s}-maker` };
  const disk = new InMemoryDisk({
    signedUrls: {
      baseUrl: 'http://localhost:3000/files',
      keys: ['e2e-signing-key-'.repeat(3)],
    },
  });

  type Body = {
    data?: Record<string, any>;
    errors?: { message: string; extensions: Record<string, any> }[];
  };
  const gql = async (
    query: string,
    variables: Record<string, unknown>,
    token: string | false,
  ) => {
    let req = request(app.getHttpServer())
      .post('/graphql')
      .send({ query, variables });
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    return (await req).body as Body;
  };
  const ok = async (
    query: string,
    variables: Record<string, unknown>,
    token: string,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeUndefined();
    return body.data!;
  };
  const errorOf = async (
    query: string,
    variables: Record<string, unknown>,
    token: string | false,
  ) => {
    const body = await gql(query, variables, token);
    expect(body.errors).toBeDefined();
    return body.errors![0].extensions;
  };

  async function signUpAs(name: string, roleCode: string) {
    const username = `${s}-${name}`;
    const signed = await registerVerifiedUser(app, prisma, {
      username,
      email: `${username}@example.test`,
      fullName: username,
      password: 'clave-de-prueba-1',
    });
    const user = await prisma.user.findUniqueOrThrow({
      where: { username },
      select: { id: true, publicId: true },
    });
    const role = await prisma.role.findUniqueOrThrow({
      where: { code: roleCode },
      select: { id: true },
    });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: role.id },
    });
    await app.get(RbacService).invalidateUser(user.publicId);
    return signed.accessToken;
  }

  const REQUEST = `mutation($n: Int) { requestImportUpload(contentLength: $n) { fileKey url method } }`;
  const CREATE = `mutation($i: CreateImportBatchInput!) { createImportBatch(input: $i) { id status totalRows errorRows summary errors { row field reason message } } }`;
  const APPROVE = `mutation($id: BigInt!, $r: String) { approveImportBatch(id: $id, reason: $r) { id status approvedBy importedAt summary } }`;
  const REASON = 'Archivo revisado';
  const HEADER =
    'internal_sku,oem_code,name,category_slug,unit_code,manufacturer,price_usd,cost_usd';
  const line = (sku: string, price = '10.00') =>
    `${sku},OEM-${sku},Pieza ${sku},${refs.slug},${refs.unit},${refs.maker},${price},5.00`;

  async function upload(csv: string, token = tokens.catalogo) {
    const bytes = Buffer.from(csv);
    const ticket = (await ok(REQUEST, { n: bytes.length }, token))
      .requestImportUpload;
    await disk.put(ticket.fileKey, bytes);
    return gql(
      CREATE,
      { i: { importType: 'PRODUCTS', fileKey: ticket.fileKey } },
      token,
    );
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(STORAGE_MODULE_OPTIONS)
      .useValue({
        default: SOURCE_DISK,
        disks: { [SOURCE_DISK]: disk, [SOURCE_SIGNER_DISK]: disk },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);

    refs.slug = (
      await prisma.productCategory.findFirstOrThrow({ select: { slug: true } })
    ).slug;
    refs.unit = (
      await prisma.unitMeasure.findFirstOrThrow({ select: { code: true } })
    ).code;
    await prisma.manufacturer.create({ data: { name: refs.maker } });

    tokens.catalogo = await signUpAs('catalogo', 'CATALOGO');
    tokens.gerente = await signUpAs('gerente', 'GERENTE');
    tokens.vendedor = await signUpAs('vendedor', 'VENDEDOR');
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      const users = (
        await prisma.user.findMany({
          where: { username: { startsWith: `${s}-` } },
          select: { id: true },
        })
      ).map((u) => u.id);
      await prisma.importBatch.deleteMany({
        where: { uploadedBy: { in: users } },
      });
      await prisma.product.deleteMany({
        where: { internalSku: { startsWith: SKU } },
      });
      await prisma.manufacturer.deleteMany({ where: { name: refs.maker } });
      await prisma.userRole.deleteMany({ where: { userId: { in: users } } });
      await prisma.userSecurity.deleteMany({
        where: { userId: { in: users } },
      });
      await deleteUsersWithPartners(prisma, users);
    }
    await app?.close();
  }, 120_000);

  it('a file with errors is REJECTED with every error by row and field, and imports nothing', async () => {
    const body = await upload(
      [
        HEADER,
        line(`${SKU}-E1`, 'diez'),
        `${SKU}-E2,OEM,Pieza,no-existe,${refs.unit},${refs.maker},1.00,`,
        line(`${SKU}-E1`),
      ].join('\n'),
    );
    expect(body.errors).toBeUndefined();
    const batch = body.data!.createImportBatch;
    expect(batch).toMatchObject({
      status: 'REJECTED',
      totalRows: 3,
      errorRows: 2,
    });
    expect(batch.errors.map((e: any) => [e.row, e.field, e.reason])).toEqual([
      [2, 'price_usd', 'INVALID'],
      [3, 'category_slug', 'NOT_FOUND'],
    ]);
    expect(batch.errors[0].message).toEqual(expect.any(String));
    expect(
      await prisma.product.count({
        where: { internalSku: { startsWith: `${SKU}-E` } },
      }),
    ).toBe(0);
  });

  it('simulates, imports on approval with audit, and a second import does not duplicate', async () => {
    const csv = [HEADER, line(`${SKU}-A`), line(`${SKU}-B`)].join('\n');
    const ready = (await upload(csv)).data!.createImportBatch;
    expect(ready).toMatchObject({
      status: 'READY',
      totalRows: 2,
      errorRows: 0,
      summary: { Product: { create: 2, update: 0 } },
    });
    expect(
      await prisma.product.count({
        where: { internalSku: { startsWith: `${SKU}-` } },
      }),
    ).toBe(0);

    // The uploader's role cannot approve.
    expect(
      (await errorOf(APPROVE, { id: ready.id, r: REASON }, tokens.catalogo))
        .code,
    ).toBe('FORBIDDEN');
    // Approving needs a reason (RN-18).
    expect(
      await errorOf(APPROVE, { id: ready.id, r: '  ' }, tokens.gerente),
    ).toMatchObject({
      code: 'VAL-001',
      details: { field: 'reason', reason: 'REQUIRED' },
    });

    const imported = (
      await ok(APPROVE, { id: ready.id, r: REASON }, tokens.gerente)
    )
      .approveImportBatch;
    expect(imported).toMatchObject({
      status: 'IMPORTED',
      summary: { Product: { create: 2, update: 0 } },
    });
    expect(imported.importedAt).toEqual(expect.any(String));
    expect(
      await prisma.product.count({
        where: { internalSku: { startsWith: `${SKU}-` } },
      }),
    ).toBe(2);
    const gerente = await prisma.user.findUniqueOrThrow({
      where: { username: `${s}-gerente` },
      select: { id: true },
    });
    const audit = await prisma.auditLog.findMany({
      where: { entityName: 'ImportBatch', userId: gerente.id },
      select: { action: true, reason: true },
    });
    expect(audit.map((a) => a.action).sort()).toEqual(['APPROVE', 'IMPORT']);
    expect(audit.find((a) => a.action === 'APPROVE')?.reason).toBe(REASON);

    // The same file again is refused; the same rows in a new file only update.
    expect((await upload(csv)).errors![0].extensions.code).toBe('CONFLICT');
    const again = (await upload(`${csv}\n`)).data!.createImportBatch;
    expect(again).toMatchObject({
      status: 'READY',
      summary: { Product: { create: 0, update: 2 } },
    });
    await ok(APPROVE, { id: again.id, r: REASON }, tokens.gerente);
    expect(
      await prisma.product.count({
        where: { internalSku: { startsWith: `${SKU}-` } },
      }),
    ).toBe(2);
  });

  it('only roles with the type permission can upload; sellers cannot see batches', async () => {
    const ticket = await errorOf(REQUEST, { n: 10 }, tokens.vendedor);
    expect(ticket.code).toBe('FORBIDDEN');
    expect(
      (await errorOf(`{ importBatches { id } }`, {}, tokens.vendedor)).code,
    ).toBe('FORBIDDEN');
    expect((await errorOf(`{ importBatches { id } }`, {}, false)).code).toBe(
      'UNAUTHENTICATED',
    );
    const template = await ok(
      `{ importTemplate(importType: "PRODUCTS") { importType csv columns { name required } } }`,
      {},
      tokens.catalogo,
    );
    expect(template.importTemplate.csv.split('\r\n')[0]).toContain(
      'internal_sku',
    );
  });
});
