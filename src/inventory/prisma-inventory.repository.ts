import { Injectable } from '@nestjs/common';
import { takeStock } from '../common/stock.js';
import type { Tx } from '../common/transaction.js';
import {
  Prisma,
  type ItemCondition,
  type PickingStatus,
  type PickingType,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { OpenLayer } from './costing.rules.js';
import type {
  InventoryRepository,
  NewPicking,
} from './inventory.repository.js';

const REASONS = {
  PURCHASE_IN: 'Entrada por compra',
  WARRANTY_CUSTODY: 'Custodia por devolución en garantía',
  SALE_OUT: 'Salida por venta',
  SALE_CANCEL_RETURN: 'Reintegro por anulación de venta',
  COUNT_DIFF: 'Ajuste por diferencia de conteo',
  SHRINKAGE_DAMAGE: 'Ajuste por merma o daño',
  WARRANTY_RETURN: 'Devolución al cliente de pieza en garantía rechazada',
  WARRANTY_SCRAP: 'Baja a dañados de pieza recibida por garantía',
  WARRANTY_REPLACEMENT: 'Salida de pieza de reemplazo por garantía',
} as const;
/** Reasons of adjustments that a supervisor approves (SE-08). */
const NEEDS_APPROVAL = new Set<string>(['COUNT_DIFF', 'SHRINKAGE_DAMAGE']);

const VIRTUAL = {
  SUPPLIER: { suffix: 'PROV', name: 'Proveedores (virtual)' },
  CUSTOMER: { suffix: 'CLI', name: 'Clientes (virtual)' },
  INVENTORY_LOSS: { suffix: 'AJU', name: 'Ajustes de inventario (virtual)' },
} as const;

@Injectable()
export class PrismaInventoryRepository implements InventoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  findPickingByPublicId(publicId: string, tx?: Tx) {
    return (tx ?? this.prisma).stockPicking.findUnique({ where: { publicId } });
  }

  async pickingTotals(tx: Tx, pickingId: bigint) {
    const moves = await tx.stockMove.findMany({
      where: { pickingId },
      select: { productId: true, doneQty: true },
    });
    return new Map(moves.map((m) => [m.productId, m.doneQty.toString()]));
  }

  listPickings(
    filter: { type?: PickingType | null; status?: PickingStatus | null },
    skip: number,
    take: number,
  ) {
    return this.prisma.stockPicking.findMany({
      where: {
        ...(filter.type ? { pickingType: filter.type } : {}),
        ...(filter.status ? { status: filter.status } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take,
    });
  }

  async findPurchase(publicId: string, tx?: Tx) {
    const purchase = await (tx ?? this.prisma).purchase.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        status: true,
        purchaseLines: { orderBy: { id: 'asc' } },
      },
    });
    if (!purchase) return null;
    return {
      id: purchase.id,
      publicId: purchase.publicId,
      status: purchase.status,
      lines: purchase.purchaseLines.map((l) => ({
        purchaseLineId: l.id,
        productId: l.productId,
        orderedQty: l.orderedQty.toString(),
        receivedQty: l.receivedQty.toString(),
        unitCostUsd: l.unitCostUsd.toString(),
      })),
    };
  }

  async lockPurchase(tx: Tx, id: bigint) {
    await tx.$queryRaw`SELECT 1 FROM "Purchase" WHERE id = ${id} FOR UPDATE`;
  }

  async findClaim(tx: Tx, publicId: string) {
    const claim = await tx.warrantyClaim.findUnique({
      where: { publicId },
      select: {
        id: true,
        publicId: true,
        productId: true,
        claimedQty: true,
        status: true,
      },
    });
    if (!claim) return null;
    const [{ returned }] = await tx.$queryRaw<
      Array<{ returned: Prisma.Decimal | null }>
    >`
      SELECT SUM(m.done_qty) AS returned
      FROM "StockMove" m JOIN "StockPicking" p ON p.id = m.picking_id
      WHERE p.warranty_claim_id = ${claim.id} AND p.picking_type = 'INCOMING_RETURN' AND p.status <> 'CANCELLED'`;
    return {
      ...claim,
      claimedQty: claim.claimedQty.toString(),
      returnedQty: (returned ?? new Prisma.Decimal(0)).toString(),
    };
  }

  async lockClaim(tx: Tx, id: bigint) {
    await tx.$queryRaw`SELECT 1 FROM "WarrantyClaim" WHERE id = ${id} FOR UPDATE`;
  }

  async setClaimStatus(
    tx: Tx,
    id: bigint,
    from: 'UNDER_REVIEW',
    to: 'IN_CUSTODY',
    now: Date,
  ) {
    const { count } = await tx.warrantyClaim.updateMany({
      where: { id, status: from },
      data: { status: to, updatedAt: now },
    });
    return count === 1;
  }

  async claimReturnLines(tx: Tx, claimId: bigint) {
    const rows = await tx.$queryRaw<
      Array<{
        productId: bigint;
        locationId: bigint;
        warehouseId: bigint;
        lotId: bigint | null;
        condition: ItemCondition;
        qty: string;
      }>
    >`SELECT m.product_id AS "productId", ml.dest_location_id AS "locationId",
             l.warehouse_id AS "warehouseId", ml.lot_id AS "lotId", ml.condition,
             SUM(ml.qty)::text AS qty
        FROM "StockMoveLine" ml
        JOIN "StockMove" m ON m.id = ml.stock_move_id
        JOIN "StockPicking" p ON p.id = m.picking_id
        JOIN "StockLocation" l ON l.id = ml.dest_location_id
       WHERE p.warranty_claim_id = ${claimId} AND p.picking_type = 'INCOMING_RETURN'
         AND p.status <> 'CANCELLED'
       GROUP BY m.product_id, ml.dest_location_id, l.warehouse_id, ml.lot_id, ml.condition
       ORDER BY ml.dest_location_id, ml.lot_id NULLS FIRST, ml.condition`;
    return rows;
  }

  async damagedLocation(tx: Tx, warehouseId: bigint) {
    const row = await tx.stockLocation.findFirst({
      where: { warehouseId, locationType: 'DAMAGED', isActive: true },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    return row?.id ?? null;
  }

  findLocations(tx: Tx, ids: bigint[]) {
    return tx.stockLocation.findMany({ where: { id: { in: ids } } });
  }

  findLots(tx: Tx, ids: bigint[]) {
    return tx.lot.findMany({
      where: { id: { in: ids } },
      select: { id: true, productId: true },
    });
  }

  async virtualLocation(
    tx: Tx,
    warehouseId: bigint,
    type: keyof typeof VIRTUAL,
  ) {
    const warehouse = await tx.warehouse.findUniqueOrThrow({
      where: { id: warehouseId },
      select: { code: true },
    });
    const code = `${warehouse.code}-${VIRTUAL[type].suffix}`;
    const location = await tx.stockLocation.upsert({
      where: { code },
      create: {
        code,
        warehouseId,
        name: VIRTUAL[type].name,
        locationType: type,
        isSellable: false,
      },
      update: {},
      select: { id: true },
    });
    return location.id;
  }

  async reasonId(tx: Tx, code: keyof typeof REASONS) {
    const reason = await tx.reasonStockMove.upsert({
      where: { code },
      create: {
        code,
        name: REASONS[code],
        requiresApproval: NEEDS_APPROVAL.has(code),
      },
      update: {},
      select: { id: true },
    });
    return reason.id;
  }

  async saleOutgoingMoves(tx: Tx, saleId: bigint) {
    const moves = await tx.stockMove.findMany({
      where: {
        picking: {
          saleId,
          pickingType: 'OUTGOING_SALE',
          status: { not: 'CANCELLED' },
        },
        stockMoveAsReversesMove: { is: null },
      },
      orderBy: { id: 'asc' },
      select: {
        id: true,
        productId: true,
        sourceLocationId: true,
        destLocationId: true,
        doneQty: true,
        unitCostUsd: true,
        saleLineId: true,
        stockMoveLines: {
          orderBy: { id: 'asc' },
          select: {
            lotId: true,
            sourceLocationId: true,
            destLocationId: true,
            condition: true,
            qty: true,
            scannedByCamera: true,
          },
        },
      },
    });
    return moves.map(({ stockMoveLines, ...move }) => ({
      ...move,
      doneQty: move.doneQty.toString(),
      unitCostUsd: move.unitCostUsd.toString(),
      lines: stockMoveLines.map((line) => ({
        ...line,
        qty: line.qty.toString(),
      })),
    }));
  }

  async nextPickingSequence(tx: Tx): Promise<bigint> {
    const [{ seq }] = await tx.$queryRaw<
      Array<{ seq: bigint }>
    >`SELECT nextval('stock_picking_number_seq') AS seq`;
    return seq;
  }

  async createPicking(tx: Tx, data: NewPicking) {
    const now = new Date();
    const picking = await tx.stockPicking.create({
      data: {
        ...(data.publicId ? { publicId: data.publicId } : {}),
        pickingNumber: data.pickingNumber,
        pickingType: data.pickingType,
        status: 'COMPLETED',
        sourceLocationId: data.sourceLocationId,
        destLocationId: data.destLocationId,
        purchaseId: data.purchaseId,
        warrantyClaimId: data.warrantyClaimId,
        saleId: data.saleId ?? null,
        reasonId: data.reasonId,
        createdBy: data.createdBy,
        completedAt: now,
        stockMoves: {
          create: data.moves.map(({ lines, ...move }) => ({
            ...move,
            stockMoveLines: { create: lines },
          })),
        },
      },
      include: {
        stockMoves: {
          select: { id: true, productId: true },
          orderBy: { id: 'asc' },
        },
      },
    });
    const { stockMoves, ...rest } = picking;
    // Nested creates insert in input order, so ascending ids follow data.moves.
    return {
      picking: rest,
      moveIds: new Map(stockMoves.map((m) => [m.productId, m.id])),
      moveIdList: stockMoves.map((m) => m.id),
    };
  }

  async addReceivedQty(tx: Tx, purchaseLineId: bigint, qty: string) {
    await tx.purchaseLine.update({
      where: { id: purchaseLineId },
      data: { receivedQty: { increment: qty } },
    });
  }

  async setPurchaseStatus(
    tx: Tx,
    id: bigint,
    status: 'RECEIVED' | 'PARTIALLY_RECEIVED',
  ) {
    await tx.purchase.update({
      where: { id },
      data: { status, updatedAt: new Date() },
    });
  }

  async addToQuant(
    tx: Tx,
    row: {
      productId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      condition: ItemCondition;
      qty: string;
    },
  ) {
    // quant_unico allows two NULL lots, so a concurrent insert is serialized with a lock on the key.
    const key = `quant:${row.productId}:${row.locationId}:${row.lotId ?? ''}:${row.condition}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
    const where = {
      productId: row.productId,
      locationId: row.locationId,
      lotId: row.lotId,
      condition: row.condition,
    };
    const { count } = await tx.stockQuant.updateMany({
      where,
      data: { qtyOnHand: { increment: row.qty }, updatedAt: new Date() },
    });
    if (count === 0)
      await tx.stockQuant.create({ data: { ...where, qtyOnHand: row.qty } });
    if (row.lotId != null)
      await tx.lot.update({
        where: { id: row.lotId },
        data: { qty: { increment: row.qty } },
      });
  }

  async removeFromQuant(
    tx: Tx,
    row: {
      productId: bigint;
      locationId: bigint;
      lotId: bigint | null;
      condition: ItemCondition;
      qty: string;
    },
  ) {
    // Only free units leave: what stays on hand still covers what is reserved.
    const count = await tx.$executeRaw`UPDATE "StockQuant"
      SET qty_on_hand = qty_on_hand - ${row.qty}::numeric, updated_at = now()
      WHERE product_id = ${row.productId} AND location_id = ${row.locationId}
        AND lot_id IS NOT DISTINCT FROM ${row.lotId} AND condition = ${row.condition}::"ItemCondition"
        AND qty_on_hand - ${row.qty}::numeric >= qty_reserved`;
    if (count !== 1) return false;
    if (row.lotId != null)
      await tx.lot.update({
        where: { id: row.lotId },
        data: { qty: { decrement: row.qty } },
      });
    return true;
  }

  async createLayer(
    tx: Tx,
    row: {
      productId: bigint;
      stockMoveId: bigint;
      qty: string;
      unitCostUsd: string;
    },
  ) {
    await tx.stockLayer.create({
      data: {
        productId: row.productId,
        stockMoveId: row.stockMoveId,
        initialQty: row.qty,
        remainingQty: row.qty,
        unitCostUsd: row.unitCostUsd,
      },
    });
  }

  async lockProductCost(tx: Tx, productId: bigint) {
    const [row] = await tx.$queryRaw<
      Array<{ costUsd: string; onHand: string }>
    >`SELECT p.cost_usd::text AS "costUsd",
             (SELECT COALESCE(SUM(q.qty_on_hand), 0) FROM "StockQuant" q
               WHERE q.product_id = p.id AND q.condition = 'AVAILABLE')::text AS "onHand"
        FROM "Product" p WHERE p.id = ${productId} FOR UPDATE OF p`;
    if (!row)
      throw new Error(`lockProductCost: product ${productId} not found`);
    return row;
  }

  async setProductCost(tx: Tx, productId: bigint, costUsd: string) {
    await tx.product.update({
      where: { id: productId },
      data: { costUsd, updatedAt: new Date() },
    });
  }

  openLayers(tx: Tx, productId: bigint) {
    return tx.$queryRaw<OpenLayer[]>`
      SELECT id, remaining_qty::text AS "remainingQty", unit_cost_usd::text AS "unitCostUsd"
        FROM "StockLayer"
       WHERE product_id = ${productId} AND remaining_qty > 0
       ORDER BY created_at, id
         FOR UPDATE`;
  }

  async consumeLayer(tx: Tx, layerId: bigint, qty: string) {
    await tx.$executeRaw`UPDATE "StockLayer" SET remaining_qty = remaining_qty - ${qty}::numeric
      WHERE id = ${layerId} AND remaining_qty >= ${qty}::numeric`;
  }

  async recalcProducts(tx: Tx, productIds: bigint[]) {
    if (!productIds.length) return;
    await tx.$executeRaw`
      UPDATE "Product" p SET
        qty_available = s.available,
        qty_reserved = s.reserved,
        qty_in_custody = s.custody,
        qty_damaged = s.damaged,
        updated_at = now()
      FROM (
        SELECT pr.id,
          COALESCE(SUM(q.qty_on_hand) FILTER (WHERE q.condition = 'AVAILABLE' AND l.is_sellable), 0) AS available,
          COALESCE(SUM(q.qty_reserved) FILTER (WHERE q.condition = 'AVAILABLE' AND l.is_sellable), 0) AS reserved,
          COALESCE(SUM(q.qty_on_hand) FILTER (WHERE q.condition = 'IN_CUSTODY'), 0) AS custody,
          COALESCE(SUM(q.qty_on_hand) FILTER (WHERE q.condition = 'DAMAGED'), 0) AS damaged
        FROM "Product" pr
        LEFT JOIN "StockQuant" q ON q.product_id = pr.id
        LEFT JOIN "StockLocation" l ON l.id = q.location_id
        WHERE pr.id IN (${Prisma.join(productIds)})
        GROUP BY pr.id
      ) s
      WHERE p.id = s.id`;
  }

  lockSellableQuants(
    tx: Tx,
    productId: bigint,
    locationId?: bigint,
    warehouseId?: bigint,
  ) {
    const location = Prisma.sql`${
      locationId == null
        ? Prisma.empty
        : Prisma.sql`AND q.location_id = ${locationId}`
    } ${
      warehouseId == null
        ? Prisma.empty
        : Prisma.sql`AND l.warehouse_id = ${warehouseId}`
    }`;
    return tx.$queryRaw<
      Array<{
        id: bigint;
        locationId: bigint;
        lotId: bigint | null;
        qtyOnHand: string;
        qtyReserved: string;
      }>
    >`SELECT q.id, q.location_id AS "locationId", q.lot_id AS "lotId",
             q.qty_on_hand::text AS "qtyOnHand", q.qty_reserved::text AS "qtyReserved"
        FROM "StockQuant" q
        JOIN "StockLocation" l ON l.id = q.location_id
       WHERE q.product_id = ${productId} AND q.condition = 'AVAILABLE'
         AND l.is_sellable AND l.is_active ${location}
       ORDER BY q.id
         FOR UPDATE OF q`;
  }

  async changeReserved(tx: Tx, quantId: bigint, qty: string) {
    // The condition travels with the update: free units to reserve, reserved units to release.
    // quant_cantidades (qty_reserved <= qty_on_hand) is the last defence.
    const amount = new Prisma.Decimal(qty);
    const updated = amount.gt(0)
      ? await tx.$executeRaw`
          UPDATE "StockQuant" SET qty_reserved = qty_reserved + ${amount}, updated_at = now()
           WHERE id = ${quantId} AND qty_on_hand - qty_reserved >= ${amount}`
      : await tx.$executeRaw`
          UPDATE "StockQuant" SET qty_reserved = qty_reserved - ${amount.neg()}, updated_at = now()
           WHERE id = ${quantId} AND qty_reserved >= ${amount.neg()}`;
    return updated === 1;
  }

  takeReserved(
    tx: Tx,
    quant: { quantId: bigint; productId: bigint; qty: string },
  ) {
    return takeStock(tx, [{ ...quant, fromReservation: true }]);
  }

  takeFree(tx: Tx, quant: { quantId: bigint; productId: bigint; qty: string }) {
    return takeStock(tx, [{ ...quant, fromReservation: false }]);
  }

  async locationWarehouses(tx: Tx, ids: bigint[]) {
    const rows = await tx.stockLocation.findMany({
      where: { id: { in: ids } },
      select: { id: true, warehouseId: true },
    });
    return new Map(rows.map((r) => [r.id, r.warehouseId]));
  }
}
