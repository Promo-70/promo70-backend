import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';
import { RbacService } from './../src/rbac/rbac.service.js';
import { registerVerifiedUser } from './helpers/auth-e2e.helper.js';

describe(
  'Customer Profile, Vehicles & History (SC-04 e2e)',
  { timeout: 120_000 },
  () => {
    let app: INestApplication<App>;
    let prisma: PrismaService;
    const s = Date.now().toString(36);
    const createdUserIds: bigint[] = [];

    let sellerToken = '';
    let customerToken = '';
    let otherCustomerToken = '';
    let customerPartnerPublicId = '';
    let sampleCar!: {
      id: bigint;
      yearFrom: number;
      carModelId: bigint;
      brandId: bigint;
    };

    const gql = (
      query: string,
      variables: Record<string, unknown> = {},
      bearer?: string,
    ) => {
      let req = request(app.getHttpServer())
        .post('/graphql')
        .send({ query, variables });
      if (bearer) req = req.set('Authorization', `Bearer ${bearer}`);
      return req;
    };

    async function createUser(username: string, roleCode?: string) {
      const signed = await registerVerifiedUser(app, prisma, {
        username,
        email: `${username}@example.test`,
        fullName: username,
        password: 'clave-de-prueba-1',
      });
      const user = await prisma.user.findUniqueOrThrow({
        where: { username },
        select: { id: true, publicId: true, partnerId: true },
      });
      createdUserIds.push(user.id);
      if (roleCode) {
        const role = await prisma.role.findUniqueOrThrow({
          where: { code: roleCode },
          select: { id: true },
        });
        await prisma.userRole.create({
          data: { userId: user.id, roleId: role.id },
        });
        await app.get(RbacService).invalidateUser(user.publicId);
      }
      const partner = await prisma.partner.findUniqueOrThrow({
        where: { id: user.partnerId! },
        select: { id: true, publicId: true },
      });
      return {
        token: signed.accessToken,
        id: user.id,
        partnerId: partner.id,
        partnerPublicId: partner.publicId,
      };
    }

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(PasswordHasher)
        .useValue(new PasswordHasher({ logN: 10 }))
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);

      const seller = await createUser(`cu-ven-${s}`, 'VENDEDOR');
      const cli = await createUser(`cu-cli-${s}`);
      const oth = await createUser(`cu-oth-${s}`);
      sellerToken = seller.token;
      customerToken = cli.token;
      otherCustomerToken = oth.token;
      customerPartnerPublicId = cli.partnerPublicId;

      const car = await prisma.car.findFirstOrThrow({
        where: { isActive: true },
        include: { carModel: { select: { id: true, carBrandId: true } } },
      });
      sampleCar = {
        id: car.id,
        yearFrom: car.yearFrom,
        carModelId: car.carModel.id,
        brandId: car.carModel.carBrandId,
      };
    });

    afterAll(async () => {
      if (createdUserIds.length > 0) {
        await prisma.user.updateMany({
          where: { id: { in: createdUserIds } },
          data: { isActive: false },
        });
      }
      await app.close();
    });

    it('saves a vehicle, retrieves consolidated profile, uses saved carId in searchByVehicle, and enforces access control', async () => {
      // 1. Customer saves a vehicle
      const saveRes = await gql(
        `mutation($input: SaveMyCarInput!) {
          saveMyCar(input: $input) {
            id publicId carId licensePlate vin alias isActive
          }
        }`,
        {
          input: {
            carId: sampleCar.id.toString(),
            licensePlate: ' ab 999 zz ',
            vin: ' 1hg cm826 33a ',
            alias: 'Mi Corolla',
          },
        },
        customerToken,
      ).expect(200);
      expect(saveRes.body.errors).toBeUndefined();
      const savedCar = saveRes.body.data.saveMyCar;
      expect(savedCar.licensePlate).toBe('AB999ZZ');
      expect(savedCar.vin).toBe('1HGCM82633A');
      expect(savedCar.isActive).toBe(true);

      // 2. Customer reads myProfile (including cars + paginated purchases & claims)
      const myProfileRes = await gql(
        `query {
          myProfile {
            partner { publicId name }
            cars {
              publicId
              carId
              licensePlate
              alias
              car { id yearFrom carModel { id carBrand { id } } }
            }
            purchases(skip: 0, take: 10) { publicId status totalUsd createdAt }
            claims(skip: 0, take: 10) { publicId status }
          }
        }`,
        {},
        customerToken,
      ).expect(200);
      expect(myProfileRes.body.errors).toBeUndefined();
      const profile = myProfileRes.body.data.myProfile;
      expect(profile.partner.publicId).toBe(customerPartnerPublicId);
      expect(profile.cars).toHaveLength(1);
      expect(profile.cars[0].carId).toBe(sampleCar.id.toString());

      // 3. Use the saved vehicle's carId as filter in searchByVehicle (RF-02)
      const saved = profile.cars[0];
      const searchRes = await gql(
        `query($input: VehicleSearchInput!) {
          searchByVehicle(input: $input) {
            __typename
            ... on ProductSearchResult { items { id oemCode name } }
            ... on VariantRequired { kind field }
          }
        }`,
        {
          input: {
            brandId: saved.car.carModel.carBrand.id,
            modelId: saved.car.carModel.id,
            year: saved.car.yearFrom,
            carId: saved.carId,
          },
        },
      ).expect(200);
      expect(searchRes.body.errors).toBeUndefined();
      expect(searchRes.body.data.searchByVehicle.__typename).toBe(
        'ProductSearchResult',
      );

      // 4. Other customer cannot view Alice's profile or modify/deactivate Alice's car: NOT_FOUND
      const foreignProfile = await gql(
        `query($id: String!) { customerProfile(publicId: $id) { partner { publicId } } }`,
        { id: customerPartnerPublicId },
        otherCustomerToken,
      );
      expect(foreignProfile.body.errors?.[0]?.extensions?.code).toBe(
        'NOT_FOUND',
      );

      const foreignUpdate = await gql(
        `mutation($id: String!, $input: UpdateMyCarInput!) {
          updateMyCar(publicId: $id, input: $input) { publicId }
        }`,
        { id: savedCar.publicId, input: { alias: 'Hack' } },
        otherCustomerToken,
      );
      expect(foreignUpdate.body.errors?.[0]?.extensions?.code).toBe('NOT_FOUND');

      const foreignDeactivate = await gql(
        `mutation($id: String!) { deactivateMyCar(publicId: $id) { publicId } }`,
        { id: savedCar.publicId },
        otherCustomerToken,
      );
      expect(foreignDeactivate.body.errors?.[0]?.extensions?.code).toBe(
        'NOT_FOUND',
      );

      // 5. Staff (VENDEDOR with customers.profile.read) can open customerProfile
      const staffProfile = await gql(
        `query($id: String!) {
          customerProfile(publicId: $id) {
            partner { publicId }
            cars { publicId licensePlate }
          }
        }`,
        { id: customerPartnerPublicId },
        sellerToken,
      ).expect(200);
      expect(staffProfile.body.errors).toBeUndefined();
      expect(staffProfile.body.data.customerProfile.cars).toHaveLength(1);

      // 6. Owner soft-deactivates their car -> isActive = false, no longer in myProfile.cars
      const deactRes = await gql(
        `mutation($id: String!) { deactivateMyCar(publicId: $id) { publicId isActive } }`,
        { id: savedCar.publicId },
        customerToken,
      ).expect(200);
      expect(deactRes.body.errors).toBeUndefined();
      expect(deactRes.body.data.deactivateMyCar.isActive).toBe(false);

      const afterDeact = await gql(
        `query { myProfile { cars { publicId } } }`,
        {},
        customerToken,
      ).expect(200);
      expect(afterDeact.body.data.myProfile.cars).toHaveLength(0);
    });
  },
);
