import type {
  POS,
  POSSession,
  POSSessionStatus,
} from '../generated/prisma/client.js';
import type { Tx } from '../common/transaction.js';

export const POS_REPOSITORY = Symbol('POS_REPOSITORY');

/** Statuses of a session that is still running: OPEN, or being closed (CLOSING_CONTROL). */
export const ACTIVE_SESSION_STATUSES: readonly POSSessionStatus[] = [
  'OPEN',
  'CLOSING_CONTROL',
];

export interface NewPos {
  code: string;
  name: string;
  warehouseId: bigint;
}

export interface PosChange {
  name?: string;
  warehouseId?: bigint;
  isActive?: boolean;
}

export interface PosSessionFilterData {
  posId?: bigint;
  cashierId?: bigint;
  status?: POSSessionStatus;
  openedFrom?: Date;
  openedTo?: Date;
}

/** POS terminals and the opening of their sessions (AF-05). */
export interface PosRepository {
  listPos(isActive: boolean | null, skip: number, take: number): Promise<POS[]>;
  findPosByPublicId(publicId: string, tx?: Tx): Promise<POS | null>;
  /** Locks the POS row FOR UPDATE: openings of the same POS queue. */
  lockPos(tx: Tx, posId: bigint): Promise<void>;
  warehouseIsActive(warehouseId: bigint, tx?: Tx): Promise<boolean>;
  createPos(tx: Tx, data: NewPos): Promise<POS>;
  updatePos(tx: Tx, posId: bigint, data: PosChange): Promise<POS>;
  /** The running (OPEN or CLOSING_CONTROL) session of a POS, if any. */
  activeSessionOfPos(tx: Tx, posId: bigint): Promise<POSSession | null>;
  /** The running (OPEN or CLOSING_CONTROL) session of a cashier, if any. */
  activeSessionOfCashier(
    cashierId: bigint,
    tx?: Tx,
  ): Promise<POSSession | null>;
  createSession(
    tx: Tx,
    data: { posId: bigint; cashierId: bigint; openedAt: Date },
  ): Promise<POSSession>;
  listSessions(
    filter: PosSessionFilterData,
    skip: number,
    take: number,
  ): Promise<POSSession[]>;
}
