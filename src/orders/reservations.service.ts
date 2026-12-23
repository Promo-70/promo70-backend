import { Inject, Injectable, Logger } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { randomUUID } from 'node:crypto';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
  type SystemActor,
} from '../common/audit.js';
import { conflictError } from '../common/errors.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { Prisma } from '../generated/prisma/client.js';
import '../i18n/translations.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { SystemParameterService } from '../system-parameters/system-parameters.service.js';
import {
  ORDERS_REPOSITORY,
  type OrdersRepository,
  type OrderWithLines,
  type ReleaseReason,
} from './orders.repository.js';
import { reservationExpiry } from './orders.rules.js';

/** Expired orders released per run of the job. */
const EXPIRY_BATCH = 100;

/**
 * Stock reservations of online orders (GC-05). Every change of quants goes through
 * InventoryService, inside the caller's transaction:
 * - `reserve` when the order is placed, for RESERVATION_TTL_MINUTES;
 * - `release` when the receipt is rejected (AF-03), the order is cancelled (GC-09) or the time runs out;
 * - `consume` when the verified order is confirmed: the reservation becomes the single stock-out.
 */
@Injectable()
export class ReservationsService {
  private readonly logger = new Logger(ReservationsService.name);

  constructor(
    @Inject(ORDERS_REPOSITORY) private readonly repo: OrdersRepository,
    private readonly inventory: InventoryService,
    private readonly parameters: SystemParameterService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  /**
   * Reserves every line of the order, in product order so two orders sharing products do not
   * deadlock. A line without enough sellable units fails with CONFLICT on `lines.<i>.qty` and the
   * caller's transaction rolls back: no partial reservation is kept.
   */
  async reserve(tx: Tx, order: OrderWithLines, now: Date): Promise<Date> {
    const minutes = await this.parameters.get('RESERVATION_TTL_MINUTES');
    const expiresAt = reservationExpiry(now, minutes);
    const lines = order.lines
      .map((line, index) => ({ line, index }))
      .sort((a, b) => (a.line.productId < b.line.productId ? -1 : 1));
    const rows = [];
    for (const { line, index } of lines) {
      const held = await this.inventory.reserve(
        tx,
        line.productId,
        new Prisma.Decimal(line.qty),
      );
      if (!held) throw insufficientStock(index, line.productId);
      for (const at of held)
        rows.push({
          saleId: order.id,
          saleLineId: line.id,
          productId: line.productId,
          locationId: at.locationId,
          qty: at.qty.toFixed(3),
          expiresAt,
        });
    }
    await this.repo.addReservations(tx, rows);
    await this.inventory.refresh(
      tx,
      order.lines.map((l) => l.productId),
    );
    return expiresAt;
  }

  /**
   * Releases the ACTIVE reservations of a sale and gives the units back. Idempotent: reservations
   * already released or consumed are skipped. Returns how many were released.
   */
  async release(
    tx: Tx,
    saleId: bigint,
    reason: ReleaseReason,
    actor: AuditActor | SystemActor,
  ): Promise<number> {
    await this.repo.lock(tx, saleId);
    const order = await this.repo.findById(tx, saleId);
    if (!order) return 0;
    const now = new Date();
    const released = [];
    for (const r of order.reservations.filter((r) => r.status === 'ACTIVE')) {
      if (!(await this.repo.markReleased(tx, r.id, reason, now))) continue;
      await this.inventory.release(tx, r.productId, {
        locationId: r.locationId,
        qty: new Prisma.Decimal(r.qty),
      });
      released.push(r);
    }
    if (!released.length) return 0;
    await this.inventory.refresh(
      tx,
      released.map((r) => r.productId),
    );
    await this.audit.record(
      actor,
      {
        action: 'UPDATE',
        entityName: 'Sale',
        entityPublicId: order.publicId,
        oldValues: { reservations: 'ACTIVE' },
        newValues: {
          reservations: 'RELEASED',
          released: released.map((r) => ({
            productId: r.productId,
            locationId: r.locationId,
            qty: r.qty,
          })),
        },
        reason,
      },
      tx,
    );
    return released.length;
  }

  /**
   * Turns the ACTIVE reservations of a verified order into its single stock-out (OUTGOING_SALE,
   * unique per sale). Called by the confirmation after the payment is verified (AF-03). Fails with
   * CONFLICT `errors.orders.nothingReserved` when nothing is reserved (already delivered, released
   * or expired), so a repeated call never takes stock twice.
   */
  async consume(tx: Tx, saleId: bigint, actor: AuditActor): Promise<bigint[]> {
    await this.repo.lock(tx, saleId);
    const order = await this.repo.findById(tx, saleId);
    const active =
      order?.reservations.filter((r) => r.status === 'ACTIVE') ?? [];
    if (!order || !active.length)
      throw conflictError('status', t('errors.orders.nothingReserved'));
    const costs = await this.repo.productCosts(
      tx,
      active.map((r) => r.productId),
    );
    const moveIds = await this.inventory.issueReserved(
      tx,
      { saleId, orderNumber: order.orderNumber, userId: actor.userId },
      active.map((r) => ({
        saleLineId: r.saleLineId,
        productId: r.productId,
        locationId: r.locationId,
        qty: new Prisma.Decimal(r.qty),
        unitCostUsd: costs.get(r.productId) ?? '0.00',
      })),
    );
    const now = new Date();
    for (const [i, r] of active.entries()) {
      if (!(await this.repo.markConsumed(tx, r.id, moveIds[i], now)))
        throw conflictError('status', t('errors.orders.nothingReserved'));
    }
    await this.audit.record(
      actor,
      {
        action: 'UPDATE',
        entityName: 'Sale',
        entityPublicId: order.publicId,
        oldValues: { reservations: 'ACTIVE' },
        newValues: { reservations: 'CONSUMED', moveIds },
        reason: 'consumeReservation',
      },
      tx,
    );
    return moveIds;
  }

  /**
   * Releases reservations past their time with no verified payment (reason EXPIRED), one order per
   * transaction. Safe with several instances: a reservation is released by an update that requires
   * it to be ACTIVE, and the order row is locked, so a second run finds nothing to do.
   */
  async releaseExpired(now = new Date()): Promise<number> {
    const saleIds = await this.repo.expiredSaleIds(now, EXPIRY_BATCH);
    let released = 0;
    for (const saleId of saleIds) {
      try {
        released += await this.transactions.run(async (tx) => {
          await this.repo.lock(tx, saleId);
          if (await this.repo.hasVerifiedPayment(tx, saleId)) return 0;
          return this.release(tx, saleId, 'EXPIRED', {
            userId: null,
            traceId: randomUUID(),
          });
        });
      } catch (error) {
        this.logger.error(
          `Releasing expired reservations of sale ${saleId} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return released;
  }
}

function insufficientStock(index: number, productId: bigint) {
  const error = conflictError(
    `lines.${index}.qty`,
    t('errors.orders.insufficientStock', { args: { line: index + 1 } }),
  );
  (error.extensions.details as Record<string, unknown>).productId =
    productId.toString();
  return error;
}
