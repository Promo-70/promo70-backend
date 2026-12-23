import type { Tx } from '../common/transaction.js';
import type { User } from '../generated/prisma/client.js';

export const STAFF_USERS_REPOSITORY = Symbol('STAFF_USERS_REPOSITORY');

export interface StaffRole {
  id: bigint;
  code: string;
  isActive: boolean;
}

/** Staff accounts and their activation (PL-16). Sign-in data lives in AuthRepository. */
export interface StaffUsersRepository {
  /** Roles whose code is in `codes` (upper case). */
  roles(codes: string[]): Promise<StaffRole[]>;
  assignRoles(
    tx: Tx,
    userId: bigint,
    roleIds: bigint[],
    assignedBy: bigint,
  ): Promise<void>;
  findByPublicId(publicId: string, tx?: Tx): Promise<User | null>;
  findById(id: bigint, tx?: Tx): Promise<User>;
  /** Locks the user row until the transaction ends. */
  lock(tx: Tx, id: bigint): Promise<void>;
  setActive(tx: Tx, id: bigint, isActive: boolean): Promise<void>;
}
