import type { PickingType } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { Tx } from './transaction.js';

export type OriginDocumentKind =
  'SALE' | 'PURCHASE' | 'WARRANTY_CLAIM' | 'INVENTORY_COUNT';

export interface MoveOrigin {
  move: { id: bigint; publicId: string };
  product: { id: bigint; name: string; internalSku: string };
  picking: { id: bigint; pickingNumber: string; pickingType: PickingType };
  /** Null only for internal transfers, the one picking type that may have no source document. */
  document: { kind: OriginDocumentKind; id: bigint } | null;
}

/**
 * A stock move with its part and the document that originated it (move -> picking -> sale,
 * purchase, warranty claim or inventory count). Null when the move does not exist.
 */
export async function findMoveOrigin(
  db: Tx | PrismaService,
  moveId: bigint,
): Promise<MoveOrigin | null> {
  const move = await db.stockMove.findUnique({
    where: { id: moveId },
    select: {
      id: true,
      publicId: true,
      product: { select: { id: true, name: true, internalSku: true } },
      picking: {
        select: {
          id: true,
          pickingNumber: true,
          pickingType: true,
          saleId: true,
          purchaseId: true,
          warrantyClaimId: true,
          inventoryCountId: true,
        },
      },
    },
  });
  if (!move) return null;

  const { saleId, purchaseId, warrantyClaimId, inventoryCountId, ...picking } =
    move.picking;
  const document =
    saleId != null
      ? { kind: 'SALE' as const, id: saleId }
      : purchaseId != null
        ? { kind: 'PURCHASE' as const, id: purchaseId }
        : warrantyClaimId != null
          ? { kind: 'WARRANTY_CLAIM' as const, id: warrantyClaimId }
          : inventoryCountId != null
            ? { kind: 'INVENTORY_COUNT' as const, id: inventoryCountId }
            : null;

  return {
    move: { id: move.id, publicId: move.publicId },
    product: move.product,
    picking,
    document,
  };
}
