import type { AuthAccount, AuthRepository, AuthUser, NewAccount } from '../auth.repository.js';

/** In-memory accounts to test AuthService without a database. */
export class FakeAuthRepository implements AuthRepository {
  accounts: AuthAccount[] = [];
  private nextId = 1n;

  async findAccountByLogin(login: string) {
    const key = login.toLowerCase();
    return this.accounts.find((a) => a.isActive && (a.email === key || a.username === key)) ?? null;
  }

  async findUserByPublicId(publicId: string) {
    const account = this.accounts.find((a) => a.isActive && a.publicId === publicId);
    return account ? toUser(account) : null;
  }

  async findTaken(email: string, username: string) {
    return {
      email: this.accounts.some((a) => a.email === email),
      username: this.accounts.some((a) => a.username === username),
    };
  }

  async createAccount(data: NewAccount) {
    const id = this.nextId++;
    const account: AuthAccount = {
      ...data,
      id,
      publicId: `00000000-0000-7000-8000-${id.toString().padStart(12, '0')}`,
      isActive: true,
      failedAttempts: 0,
      lockedUntil: null,
      emailVerifiedAt: null,
      roles: [],
      permissions: [],
    };
    this.accounts.push(account);
    return account;
  }

  async recordFailedLogin(userId: bigint, failedAttempts: number, lockedUntil: Date | null) {
    Object.assign(this.byId(userId), { failedAttempts, lockedUntil });
  }

  async recordSuccessfulLogin(userId: bigint, _at: Date, newPasswordHash?: string) {
    const account = this.byId(userId);
    Object.assign(account, { failedAttempts: 0, lockedUntil: null });
    if (newPasswordHash) account.passwordHash = newPasswordHash;
  }

  private byId(id: bigint) {
    const account = this.accounts.find((a) => a.id === id);
    if (!account) throw new Error(`Account ${id} is not loaded in the fake`);
    return account;
  }
}

function toUser(a: AuthAccount): AuthUser {
  return {
    id: a.id,
    publicId: a.publicId,
    username: a.username,
    email: a.email,
    fullName: a.fullName,
    emailVerified: a.emailVerifiedAt != null,
    roles: a.roles,
    permissions: a.permissions,
  };
}
