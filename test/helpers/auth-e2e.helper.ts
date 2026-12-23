import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaService } from '../../src/prisma/prisma.service.js';

export interface TestUserInput {
  username: string;
  email: string;
  fullName: string;
  password: string;
}

/**
 * Registers a test user, stamps `emailVerifiedAt` in PostgreSQL, and signs in
 * to obtain a bearer `accessToken` + `refreshToken` for e2e suites outside auth.
 */
export async function registerVerifiedUser(
  app: INestApplication<App>,
  prisma: PrismaService,
  input: TestUserInput,
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: { id: string; username: string };
}> {
  const regRes = await request(app.getHttpServer())
    .post('/graphql')
    .send({
      query: `mutation($i: RegisterInput!) { register(input: $i) { user { id username } } }`,
      variables: { i: input },
    });
  if (regRes.body.errors) {
    throw new Error(
      `registerVerifiedUser register failed: ${JSON.stringify(regRes.body.errors)}`,
    );
  }

  const dbUser = await prisma.user.findUniqueOrThrow({
    where: { username: input.username.toLowerCase() },
    select: { id: true },
  });
  await prisma.userToken.deleteMany({ where: { userId: dbUser.id } });
  await prisma.userSecurity.update({
    where: { userId: dbUser.id },
    data: { emailVerifiedAt: new Date() },
  });

  const loginRes = await request(app.getHttpServer())
    .post('/graphql')
    .send({
      query: `mutation($i: LoginInput!) { login(input: $i) { accessToken refreshToken user { id username } } }`,
      variables: { i: { login: input.username, password: input.password } },
    });
  if (loginRes.body.errors) {
    throw new Error(
      `registerVerifiedUser login failed: ${JSON.stringify(loginRes.body.errors)}`,
    );
  }

  return loginRes.body.data.login as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; username: string };
  };
}

/**
 * Deletes test users and the partner record each one got on insert (GC-04 trigger). Delete what
 * refers to the users first (roles, security). AuditLog is append-only (RNF-02) and its FK to User
 * restricts deletes: a user with audit rows is deactivated and kept, never deleted. A partner still
 * used elsewhere (a kept user included) is kept.
 */
export async function deleteUsersWithPartners(
  prisma: PrismaService,
  userIds: bigint[],
): Promise<void> {
  if (userIds.length === 0) return;
  const audited = new Set(
    (
      await prisma.auditLog.findMany({
        where: { userId: { in: userIds } },
        select: { userId: true },
        distinct: ['userId'],
      })
    ).flatMap((row) => (row.userId == null ? [] : [row.userId])),
  );
  const kept = userIds.filter((id) => audited.has(id));
  const deletable = userIds.filter((id) => !audited.has(id));
  if (kept.length > 0) {
    await prisma.user.updateMany({
      where: { id: { in: kept } },
      data: { isActive: false },
    });
  }
  const partnerIds = (
    await prisma.user.findMany({
      where: { id: { in: deletable } },
      select: { partnerId: true },
    })
  ).flatMap((u) => (u.partnerId == null ? [] : [u.partnerId]));
  await prisma.user.deleteMany({ where: { id: { in: deletable } } });
  await prisma.partner.deleteMany({
    where: {
      id: { in: partnerIds },
      users: { none: {} },
      sales: { none: {} },
      purchases: { none: {} },
      invoices: { none: {} },
      payments: { none: {} },
      clientCars: { none: {} },
      warrantyClaims: { none: {} },
      repositionRules: { none: {} },
    },
  });
}
