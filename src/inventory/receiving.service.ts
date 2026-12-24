import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
} from '../common/audit.js';
import { conflictError, notFoundError, page } from '../common/errors.js';
import { idempotent } from '../common/idempotency.js';
import { TransactionService, type Tx } from '../common/transaction.js';
import { validationError } from '../common/validation-error.js';
import {
  Prisma,
  type PickingStatus,
  type PickingType,
  type StockPicking,
} from '../generated/prisma/client.js';
import '../i18n/translations.js';
import {
  INVENTORY_REPOSITORY,
  type InventoryRepository,
  type NewMove,
  type PurchaseForReceipt,
} from './inventory.repository.js';
import {
  documentRequired,
  exceedsOrdered,
  locationAllows,
  locationNotAllowed,
  pickingNumber,
  purchaseStatusAfter,
  type ReceiptDifference,
  type ReceiptLine,
  type ReceiptLineInput,
  receiptDifferences,
  receiptLines,
  totalsByProduct,
} from './inventory.rules.js';
import { InventoryService } from './inventory.service.js';

export interface ReceivePurchase {
  publicId?: string | null;
  /** Public id of the purchase order */
  purchaseId?: string | null;
  destLocationId?: bigint | null;
  lines?: ReceiptLineInput[] | null;
}

export interface ReceiveReturn {
  publicId?: string | null;
  /** Public id of the warranty claim */
  warrantyClaimId?: string | null;
  destLocationId?: bigint | null;
  lines?: ReceiptLineInput[] | null;
}

export interface PurchaseReceipt {
  picking: StockPicking;
  differences: ReceiptDifference[];
}

const RECEIVABLE = new Set(['APPROVED', 'PARTIALLY_RECEIVED']);
const CLOSED_CLAIMS = new Set(['REJECTED', 'RESOLVED']);

/**
 * Receipts (SE-07): against an approved purchase order, or a return against a warranty claim. Stock
 * changes only through InventoryService, in the same transaction as the picking, the order lines and
 * the audit entry. The picking's publicId makes a retry return the receipt already made.
 */
@Injectable()
export class ReceivingService {
  constructor(
    @Inject(INVENTORY_REPOSITORY) private readonly repo: InventoryRepository,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly inventory: InventoryService,
  ) {}

  /** What is still to be received on an order, line by line. */
  async preview(purchasePublicId: string) {
    const purchase = await this.repo.findPurchase(purchasePublicId);
    if (!purchase) throw notFoundError();
    return purchase.lines.map((l) => ({
      ...l,
      pendingQty: Prisma.Decimal.max(
        new Prisma.Decimal(l.orderedQty).minus(l.receivedQty),
        0,
      ).toString(),
    }));
  }

  list(
    filter: { type?: PickingType | null; status?: PickingStatus | null },
    skip?: number | null,
    take?: number | null,
  ) {
    const p = page(skip, take);
    return this.repo.listPickings(filter, p.skip, p.take);
  }

  async receivePurchase(
    input: ReceivePurchase,
    actor: AuditActor,
  ): Promise<PurchaseReceipt> {
    return this.transactions.run((tx) =>
      this.receivePurchaseInTx(tx, input, actor),
    );
  }

  /** Runs purchase receipt inside a caller-managed transaction (used by offline sync PL-01). */
  async receivePurchaseInTx(
    tx: Tx,
    input: ReceivePurchase,
    actor: AuditActor,
  ): Promise<PurchaseReceipt> {
    if (!input.purchaseId) throw documentRequired('purchaseId');
    const lines = receiptLines(input.lines, input.destLocationId, 'AVAILABLE');
    const purchaseId = input.purchaseId;

    const found = await this.repo.findPurchase(purchaseId, tx);
    if (!found) throw notFoundError();
    // Locked before the retry check: two requests with the same publicId run one after the other.
    await this.repo.lockPurchase(tx, found.id);
    const create = async (): Promise<PurchaseReceipt> => {
      const purchase = (await this.repo.findPurchase(purchaseId, tx))!;
      if (!RECEIVABLE.has(purchase.status))
        throw conflictError('purchaseId', t('errors.inventory.notReceivable'));

      const byProduct = new Map(purchase.lines.map((l) => [l.productId, l]));
      if (lines.some((l) => !byProduct.has(l.productId)))
        throw validationError('productId', 'INVALID');
      const totals = totalsByProduct(lines);
      for (const [productId, qty] of totals) {
        const line = byProduct.get(productId)!;
        if (qty.plus(line.receivedQty).gt(line.orderedQty))
          throw exceedsOrdered();
      }
      const warehouseId = await this.checkLocations(tx, lines);
      await this.checkLots(tx, lines);

      const source = await this.repo.virtualLocation(
        tx,
        warehouseId,
        'SUPPLIER',
      );
      const moves: NewMove[] = [...totals].map(([productId, qty]) => {
        const line = byProduct.get(productId)!;
        return {
          productId,
          sourceLocationId: source,
          destLocationId: lines.find((l) => l.productId === productId)!
            .locationId,
          expectedQty: new Prisma.Decimal(line.orderedQty)
            .minus(line.receivedQty)
            .toFixed(3),
          doneQty: qty.toFixed(3),
          unitCostUsd: line.unitCostUsd,
          purchaseLineId: line.purchaseLineId,
          lines: this.moveLines(lines, productId, source),
        };
      });
      const { picking, moveIds } = await this.repo.createPicking(tx, {
        publicId: input.publicId ?? undefined,
        pickingNumber: pickingNumber(
          'REC',
          await this.repo.nextPickingSequence(tx),
        ),
        pickingType: 'INCOMING_PURCHASE',
        sourceLocationId: source,
        destLocationId: input.destLocationId ?? lines[0].locationId,
        purchaseId: purchase.id,
        warrantyClaimId: null,
        reasonId: await this.repo.reasonId(tx, 'PURCHASE_IN'),
        createdBy: actor.userId,
        moves,
      });
      for (const [productId, qty] of totals)
        await this.repo.addReceivedQty(
          tx,
          byProduct.get(productId)!.purchaseLineId,
          qty.toFixed(3),
        );
      await this.inventory.receive(
        tx,
        lines.map((l) => ({
          productId: l.productId,
          locationId: l.locationId,
          lotId: l.lotId,
          condition: l.condition,
          qty: l.doneQty,
        })),
      );
      // Good units enter at the purchase cost: a layer each, and the product cost moves (COSTING_METHOD).
      await this.inventory.costIn(
        tx,
        [
          ...totalsByProduct(lines.filter((l) => l.condition === 'AVAILABLE')),
        ].map(([productId, qty]) => ({
          productId,
          stockMoveId: moveIds.get(productId)!,
          qty,
          unitCostUsd: byProduct.get(productId)!.unitCostUsd,
        })),
      );
      const differences = receiptDifferences(purchase.lines, totals);
      const status = purchaseStatusAfter(differences);
      await this.repo.setPurchaseStatus(tx, purchase.id, status);
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'StockPicking',
          entityPublicId: picking.publicId,
          newValues: { ...picking, purchaseStatus: status, lines },
        },
        tx,
      );
      return { picking, differences };
    };
    if (!input.publicId) return create();
    return idempotent<PurchaseReceipt>(input.publicId, {
      find: async () => {
        const picking = await this.repo.findPickingByPublicId(
          input.publicId!,
          tx,
        );
        return picking
          ? {
              picking,
              differences: await this.retryDifferences(
                tx,
                (await this.repo.findPurchase(purchaseId, tx))!,
                picking.id,
              ),
            }
          : null;
      },
      create,
      same: ({ picking }) =>
        picking.pickingType === 'INCOMING_PURCHASE' &&
        picking.purchaseId === found.id,
    });
  }

  async receiveReturn(
    input: ReceiveReturn,
    actor: AuditActor,
  ): Promise<StockPicking> {
    return this.transactions.run((tx) =>
      this.receiveReturnInTx(tx, input, actor),
    );
  }

  /**
   * Runs return receipt inside a caller-managed transaction (used by after-sales SC-02). Whichever
   * mutation brings the units back (this one, SE-07, or receiveWarrantyItem, SC-02), the claim moves
   * UNDER_REVIEW -> IN_CUSTODY once every claimed unit has been received (see syncClaimCustody); a
   * partial receipt leaves it UNDER_REVIEW until the rest arrives.
   */
  async receiveReturnInTx(
    tx: Tx,
    input: ReceiveReturn,
    actor: AuditActor,
  ): Promise<StockPicking> {
    if (!input.warrantyClaimId) throw documentRequired('warrantyClaimId');
    const lines = receiptLines(input.lines, input.destLocationId, 'IN_CUSTODY');
    if (lines.some((l) => l.condition === 'AVAILABLE'))
      throw validationError('condition', 'INVALID');
    const claimId = input.warrantyClaimId;

    const found = await this.repo.findClaim(tx, claimId);
    if (!found) throw notFoundError();
    const create = async () => {
      await this.repo.lockClaim(tx, found.id);
      const claim = (await this.repo.findClaim(tx, claimId))!;
      if (CLOSED_CLAIMS.has(claim.status))
        throw conflictError(
          'warrantyClaimId',
          t('errors.inventory.claimClosed'),
        );
      if (lines.some((l) => l.productId !== claim.productId))
        throw validationError('productId', 'INVALID');
      const total = totalsByProduct(lines).get(claim.productId)!;
      if (total.plus(claim.returnedQty).gt(claim.claimedQty))
        throw exceedsOrdered();
      const warehouseId = await this.checkLocations(tx, lines);
      await this.checkLots(tx, lines);
      const source = await this.repo.virtualLocation(
        tx,
        warehouseId,
        'CUSTOMER',
      );
      const { picking } = await this.repo.createPicking(tx, {
        publicId: input.publicId ?? undefined,
        pickingNumber: pickingNumber(
          'DEV',
          await this.repo.nextPickingSequence(tx),
        ),
        pickingType: 'INCOMING_RETURN',
        sourceLocationId: source,
        destLocationId: input.destLocationId ?? lines[0].locationId,
        purchaseId: null,
        warrantyClaimId: claim.id,
        reasonId: await this.repo.reasonId(tx, 'WARRANTY_CUSTODY'),
        createdBy: actor.userId,
        moves: [
          {
            productId: claim.productId,
            sourceLocationId: source,
            destLocationId: lines[0].locationId,
            expectedQty: new Prisma.Decimal(claim.claimedQty)
              .minus(claim.returnedQty)
              .toFixed(3),
            doneQty: total.toFixed(3),
            unitCostUsd: '0',
            purchaseLineId: null,
            lines: this.moveLines(lines, claim.productId, source),
          },
        ],
      });
      await this.inventory.receive(
        tx,
        lines.map((l) => ({
          productId: l.productId,
          locationId: l.locationId,
          lotId: l.lotId,
          condition: l.condition,
          qty: l.doneQty,
        })),
      );
      await this.audit.record(
        actor,
        {
          action: 'CREATE',
          entityName: 'StockPicking',
          entityPublicId: picking.publicId,
          newValues: { ...picking, lines },
        },
        tx,
      );
      return picking;
    };
    const picking = !input.publicId
      ? await create()
      : await idempotent(input.publicId, {
          find: () => this.repo.findPickingByPublicId(input.publicId!, tx),
          create,
          same: (p) =>
            p.pickingType === 'INCOMING_RETURN' &&
            p.warrantyClaimId === found.id,
        });
    await this.syncClaimCustody(tx, claimId, actor);
    return picking;
  }

  /**
   * UNDER_REVIEW -> IN_CUSTODY (SC-02 RF-01) once the claim's INCOMING_RETURN pickings (not
   * cancelled) hold every claimed unit, with its audit entry. Locks the claim; true when it moved.
   */
  async syncClaimCustody(
    tx: Tx,
    claimPublicId: string,
    actor: AuditActor,
  ): Promise<boolean> {
    const found = await this.repo.findClaim(tx, claimPublicId);
    if (!found) throw notFoundError();
    await this.repo.lockClaim(tx, found.id);
    const claim = (await this.repo.findClaim(tx, claimPublicId))!;
    if (claim.status !== 'UNDER_REVIEW') return false;
    if (new Prisma.Decimal(claim.returnedQty).lt(claim.claimedQty))
      return false;
    if (
      !(await this.repo.setClaimStatus(
        tx,
        claim.id,
        'UNDER_REVIEW',
        'IN_CUSTODY',
        new Date(),
      ))
    )
      return false;
    await this.audit.record(
      actor,
      {
        action: 'UPDATE',
        entityName: 'WarrantyClaim',
        entityPublicId: claim.publicId,
        oldValues: { status: 'UNDER_REVIEW' },
        newValues: { status: 'IN_CUSTODY', returnedQty: claim.returnedQty },
      },
      tx,
    );
    return true;
  }

  /** Every location exists, is active, fits its line's condition, and all are in one warehouse. */
  private async checkLocations(tx: Tx, lines: ReceiptLine[]): Promise<bigint> {
    const ids = [...new Set(lines.map((l) => l.locationId))];
    const locations = new Map(
      (await this.repo.findLocations(tx, ids)).map((l) => [l.id, l]),
    );
    for (const line of lines) {
      const location = locations.get(line.locationId);
      if (!location || !locationAllows(line.condition, location))
        throw locationNotAllowed();
    }
    const warehouses = new Set(
      [...locations.values()].map((l) => l.warehouseId),
    );
    if (warehouses.size !== 1) throw locationNotAllowed();
    return [...warehouses][0];
  }

  private async checkLots(tx: Tx, lines: ReceiptLine[]): Promise<void> {
    const ids = [
      ...new Set(lines.flatMap((l) => (l.lotId == null ? [] : [l.lotId]))),
    ];
    if (!ids.length) return;
    const lots = new Map(
      (await this.repo.findLots(tx, ids)).map((l) => [l.id, l.productId]),
    );
    if (lines.some((l) => l.lotId != null && lots.get(l.lotId) !== l.productId))
      throw validationError('lotId', 'INVALID');
  }

  private moveLines(
    lines: ReceiptLine[],
    productId: bigint,
    source: bigint,
  ): NewMove['lines'] {
    return lines
      .filter((l) => l.productId === productId)
      .map((l) => ({
        lotId: l.lotId,
        sourceLocationId: source,
        destLocationId: l.locationId,
        condition: l.condition,
        qty: l.doneQty.toFixed(3),
        scannedByCamera: l.scannedByCamera,
      }));
  }

  /** Differences of a receipt already made, for a retry with the same publicId. */
  private async retryDifferences(
    tx: Tx,
    purchase: PurchaseForReceipt,
    pickingId: bigint,
  ): Promise<ReceiptDifference[]> {
    const done = await this.repo.pickingTotals(tx, pickingId);
    const now = new Map(
      [...done].map(([productId, qty]) => [productId, new Prisma.Decimal(qty)]),
    );
    const before = purchase.lines.map((l) => ({
      ...l,
      receivedQty: new Prisma.Decimal(l.receivedQty)
        .minus(now.get(l.productId) ?? 0)
        .toString(),
    }));
    return receiptDifferences(before, now);
  }
}
