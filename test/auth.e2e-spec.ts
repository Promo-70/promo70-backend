import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { PrismaService } from './../src/prisma/prisma.service.js';

// Runs against the database in DATABASE_URL (Dev) and deletes the user it creates.
describe('Auth (e2e)', { timeout: 60_000 }, () => {
  let app: INestApplication<App>;
  const suffix = Date.now().toString(36);
  const username = `e2e-${suffix}`;
  const email = `e2e-${suffix}@example.test`;
  const password = 'clave-de-prueba-1';

  const gql = (query: string, variables: Record<string, unknown> = {}, token?: string) => {
    const req = request(app.getHttpServer()).post('/graphql').send({ query, variables });
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  const REGISTER = `mutation($input: RegisterInput!) { register(input: $input) { accessToken expiresIn user { id username email emailVerified roles } } }`;
  const LOGIN = `mutation($input: LoginInput!) { login(input: $input) { accessToken user { username } } }`;
  const ME = `{ me { id username roles } }`;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    const prisma = app.get(PrismaService);
    const user = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (user) {
      await prisma.userSecurity.deleteMany({ where: { userId: user.id } });
      await prisma.user.delete({ where: { id: user.id } });
    }
    await app.close();
  });

  it('registers, signs in and reads the signed-in user', async () => {
    const registered = await gql(REGISTER, { input: { username, email, fullName: 'Prueba E2E', password } }).expect(200);
    expect(registered.body.errors).toBeUndefined();
    const { accessToken, user } = registered.body.data.register;
    expect(user).toMatchObject({ username, email, emailVerified: false, roles: [] });

    // me needs a token
    const anonymous = await gql(ME);
    expect(anonymous.body.errors?.[0]?.extensions?.code).toBe('UNAUTHENTICATED');
    const me = await gql(ME, {}, accessToken).expect(200);
    expect(me.body.data.me).toEqual({ id: user.id, username, roles: [] });

    // The duplicate is refused
    const duplicate = await gql(REGISTER, { input: { username, email, fullName: 'Otra', password } });
    expect(duplicate.body.errors?.[0]?.extensions).toMatchObject({ code: 'CONFLICT', details: { field: 'email' } });

    // Login with the email in capitals
    const login = await gql(LOGIN, { input: { login: email.toUpperCase(), password } });
    expect(login.body.data.login.user.username).toBe(username);

    expect((await gql(ME, {}, login.body.data.login.accessToken)).body.data.me.username).toBe(username);

    // No refresh tokens for now: the operations do not exist
    const refresh = await gql(`mutation { refreshToken(refreshToken: "x") { accessToken } }`);
    expect(refresh.body.errors?.[0]?.extensions?.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('answers wrong credentials in Spanish with ?lang=es', async () => {
    const res = await request(app.getHttpServer())
      .post('/graphql?lang=es')
      .send({ query: LOGIN, variables: { input: { login: 'nadie-existe', password: 'x' } } });
    expect(res.body.errors[0]).toMatchObject({ message: 'Usuario o contraseña incorrectos.', extensions: { code: 'UNAUTHENTICATED' } });
  });

  it('keeps the public search and health open', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
    const search = await gql(`{ vehicleBrands { id name } }`);
    expect(search.body.errors).toBeUndefined();
  });
});
