/** The signed-in user, loaded on every authenticated request (roles are read here, never from the token). */
export interface AuthUser {
  id: bigint;
  publicId: string;
  username: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
  /** Role codes, e.g. VENDEDOR. Empty for customers who registered themselves. */
  roles: string[];
  /** Distinct permission codes granted through active roles, e.g. catalog.write. */
  permissions: string[];
}

/** A user with the credential data sign-in needs. */
export interface AuthAccount extends Omit<AuthUser, 'emailVerified'> {
  isActive: boolean;
  passwordHash: string | null;
  failedAttempts: number;
  lockedUntil: Date | null;
  emailVerifiedAt: Date | null;
}

export interface NewAccount {
  username: string;
  email: string;
  fullName: string;
  passwordHash: string;
}

/** Data AuthService needs from the database. The Prisma implementation is in prisma-auth.repository.ts. */
export interface AuthRepository {
  /** Active account whose email or username equals `login` (already lowercased). */
  findAccountByLogin(login: string): Promise<AuthAccount | null>;
  /** Active user by public id (the token subject). */
  findUserByPublicId(publicId: string): Promise<AuthUser | null>;
  /** Whether the email or the username already belongs to an account. */
  findTaken(email: string, username: string): Promise<{ email: boolean; username: boolean }>;
  /** Creates the user and its credentials in one transaction. */
  createAccount(data: NewAccount): Promise<AuthAccount>;
  recordFailedLogin(userId: bigint, failedAttempts: number, lockedUntil: Date | null): Promise<void>;
  /** Resets failed attempts and the lock, stamps the sign-in, and stores a rehashed password when given. */
  recordSuccessfulLogin(userId: bigint, at: Date, newPasswordHash?: string): Promise<void>;
}

export const AUTH_REPOSITORY = Symbol('AUTH_REPOSITORY');
