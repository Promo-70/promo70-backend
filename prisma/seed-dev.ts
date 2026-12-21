// Development-only user seed: creates one test user per base role.
// NEVER runs when NODE_ENV=production. Requires DEV_SEED_PASSWORD in .env.
//
//   pnpm db:seed:dev
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import { PasswordHasher } from '@nestjs/authentication';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

export const DEV_USERS = [
  { username: 'admin', email: 'admin@dev', fullName: 'Administrador Dev', roleCode: 'ADMIN' },
  { username: 'gerente', email: 'gerente@dev', fullName: 'Gerente Dev', roleCode: 'GERENTE' },
  { username: 'vendedor', email: 'vendedor@dev', fullName: 'Vendedor Dev', roleCode: 'VENDEDOR' },
  { username: 'catalogo', email: 'catalogo@dev', fullName: 'Catálogo Dev', roleCode: 'CATALOGO' },
  { username: 'cajero', email: 'cajero@dev', fullName: 'Cajero Dev', roleCode: 'CAJERO' },
  { username: 'almacenista', email: 'almacenista@dev', fullName: 'Almacenista Dev', roleCode: 'ALMACENISTA' },
] as const;

export function assertDevSeedAllowed(env: Record<string, string | undefined> = process.env): string {
  if (env.NODE_ENV === 'production') {
    throw new Error('Dev user seed cannot run when NODE_ENV=production.');
  }
  const password = env.DEV_SEED_PASSWORD?.trim();
  if (!password) {
    throw new Error('DEV_SEED_PASSWORD is required to run the development user seed.');
  }
  return password;
}

async function main() {
  const password = assertDevSeedAllowed(process.env);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set.');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    const hasher = new PasswordHasher();
    const passwordHash = await hasher.hash(password);
    const seedAuthor = await prisma.user.findUnique({ where: { username: 'seed' }, select: { id: true } });

    for (const u of DEV_USERS) {
      const role = await prisma.role.findUnique({ where: { code: u.roleCode }, select: { id: true } });
      if (!role) {
        throw new Error(`Role "${u.roleCode}" does not exist. Run "pnpm db:seed" first.`);
      }

      const user = await prisma.user.upsert({
        where: { username: u.username },
        update: { email: u.email, fullName: u.fullName, isActive: true },
        create: { username: u.username, email: u.email, fullName: u.fullName, isActive: true },
      });

      const now = new Date();
      await prisma.userSecurity.upsert({
        where: { userId: user.id },
        update: { passwordHash, failedAttempts: 0, lockedUntil: null, emailVerifiedAt: now },
        create: { userId: user.id, passwordHash, emailVerifiedAt: now },
      });

      await prisma.userRole.deleteMany({
        where: { userId: user.id, roleId: { not: role.id } },
      });
      await prisma.userRole.upsert({
        where: { userId_roleId: { userId: user.id, roleId: role.id } },
        update: { assignedBy: seedAuthor?.id ?? null },
        create: { userId: user.id, roleId: role.id, assignedBy: seedAuthor?.id ?? null },
      });
    }

    console.log(`Dev users ready (${DEV_USERS.length}): ${DEV_USERS.map((u) => `${u.email} [${u.roleCode}]`).join(', ')}`);
  } finally {
    await prisma.$disconnect();
  }
}

const isEntrypoint = process.argv[1] != null && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  await main();
}
