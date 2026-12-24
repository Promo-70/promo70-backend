import type { POS, POSSession } from '../../generated/prisma/client.js';
import {
  ACTIVE_SESSION_STATUSES,
  type NewPos,
  type PosChange,
  type PosRepository,
  type PosSessionFilterData,
} from '../pos.repository.js';

/** In-memory PosRepository for unit tests (AF-05). */
export class FakePosRepository implements PosRepository {
  readonly terminals: POS[] = [];
  readonly sessions: POSSession[] = [];
  readonly activeWarehouses = new Set<bigint>([1n, 2n]);
  readonly locked: bigint[] = [];
  private seq = 1n;

  private uuid(prefix: string) {
    const n = (this.seq++).toString(16).padStart(12, '0');
    return `0195a000-0000-7000-8000-${prefix}${n.slice(prefix.length)}`;
  }

  async listPos(isActive: boolean | null, skip: number, take: number) {
    return this.terminals
      .filter((p) => isActive === null || p.isActive === isActive)
      .slice(skip, skip + take);
  }

  async findPosByPublicId(publicId: string) {
    return this.terminals.find((p) => p.publicId === publicId) ?? null;
  }

  async lockPos(_tx: unknown, posId: bigint) {
    this.locked.push(posId);
  }

  async warehouseIsActive(warehouseId: bigint) {
    return this.activeWarehouses.has(warehouseId);
  }

  async createPos(_tx: unknown, data: NewPos): Promise<POS> {
    const now = new Date('2026-12-23T08:00:00Z');
    const pos: POS = {
      id: this.seq,
      publicId: this.uuid('a'),
      ...data,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
    this.terminals.push(pos);
    return pos;
  }

  async updatePos(_tx: unknown, posId: bigint, data: PosChange) {
    const i = this.terminals.findIndex((p) => p.id === posId);
    this.terminals[i] = { ...this.terminals[i], ...data };
    return this.terminals[i];
  }

  async activeSessionOfPos(_tx: unknown, posId: bigint) {
    return (
      this.sessions.find(
        (s) => s.posId === posId && ACTIVE_SESSION_STATUSES.includes(s.status),
      ) ?? null
    );
  }

  async activeSessionOfCashier(cashierId: bigint) {
    return (
      this.sessions.find(
        (s) =>
          s.cashierId === cashierId &&
          ACTIVE_SESSION_STATUSES.includes(s.status),
      ) ?? null
    );
  }

  async createSession(
    _tx: unknown,
    data: { posId: bigint; cashierId: bigint; openedAt: Date },
  ): Promise<POSSession> {
    const session: POSSession = {
      id: this.seq,
      publicId: this.uuid('b'),
      ...data,
      status: 'OPEN',
      closedAt: null,
      differenceAuthorizedBy: null,
      differenceAuthorizationReason: null,
      updatedAt: data.openedAt,
    };
    this.sessions.push(session);
    return session;
  }

  async listSessions(filter: PosSessionFilterData, skip: number, take: number) {
    return this.sessions
      .filter(
        (s) =>
          (filter.posId === undefined || s.posId === filter.posId) &&
          (filter.cashierId === undefined ||
            s.cashierId === filter.cashierId) &&
          (filter.status === undefined || s.status === filter.status) &&
          (filter.openedFrom === undefined ||
            s.openedAt >= filter.openedFrom) &&
          (filter.openedTo === undefined || s.openedAt <= filter.openedTo),
      )
      .slice(skip, skip + take);
  }
}
