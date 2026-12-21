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
): Promise<{ accessToken: string; refreshToken: string; user: { id: string; username: string } }> {
  const regRes = await request(app.getHttpServer())
    .post('/graphql')
    .send({
      query: `mutation($i: RegisterInput!) { register(input: $i) { user { id username } } }`,
      variables: { i: input },
    });
  if (regRes.body.errors) {
    throw new Error(`registerVerifiedUser register failed: ${JSON.stringify(regRes.body.errors)}`);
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
    throw new Error(`registerVerifiedUser login failed: ${JSON.stringify(loginRes.body.errors)}`);
  }

  return loginRes.body.data.login as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; username: string };
  };
}
