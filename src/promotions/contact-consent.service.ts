import { Inject, Injectable } from '@nestjs/common';
import { t } from '@nestjs/i18n';
import { GraphQLError } from 'graphql';
import {
  AUDIT_RECORDER,
  type AuditActor,
  type AuditRecorder,
  lockRow,
} from '../common/audit.js';
import { TransactionService } from '../common/transaction.js';
import '../i18n/translations.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { MarketingConsentStatus } from './promotion.types.js';

/**
 * Manages the authenticated customer's commercial contact consent (`Partner.acceptsMarketingContact`)
 * with timestamped updates and transactional audit logging (SC-03 RF-05 / RT-04).
 */
@Injectable()
export class ContactConsentService {
  /** Clock, replaced in tests. */
  now = () => new Date();

  constructor(
    private readonly prisma: PrismaService,
    private readonly transactions: TransactionService,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  async myMarketingConsent(userId: bigint): Promise<MarketingConsentStatus> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        partner: {
          select: {
            acceptsMarketingContact: true,
            marketingConsentUpdatedAt: true,
          },
        },
      },
    });
    if (!user?.partner) {
      return { acceptsMarketingContact: false, updatedAt: null };
    }
    return {
      acceptsMarketingContact: user.partner.acceptsMarketingContact,
      updatedAt: user.partner.marketingConsentUpdatedAt,
    };
  }

  /**
   * Updates `Partner.acceptsMarketingContact` and `marketingConsentUpdatedAt` in one transaction
   * alongside `AuditService.record`. Idempotent: no write or audit if the value is unchanged.
   */
  async setMarketingConsent(
    accepts: boolean,
    actor: AuditActor,
  ): Promise<MarketingConsentStatus> {
    return this.transactions.run(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: actor.userId },
        select: { partnerId: true },
      });
      if (!user?.partnerId) {
        throw new GraphQLError(t('errors.promotions.noPartner'), {
          extensions: { code: 'FAILED_PRECONDITION' },
        });
      }
      // Lock first, so the old value audited is the one this change replaces.
      await lockRow(tx, 'Partner', user.partnerId);
      const partner = await tx.partner.findUnique({
        where: { id: user.partnerId },
        select: {
          id: true,
          publicId: true,
          acceptsMarketingContact: true,
          marketingConsentUpdatedAt: true,
        },
      });
      if (!partner) {
        throw new GraphQLError(t('errors.promotions.noPartner'), {
          extensions: { code: 'FAILED_PRECONDITION' },
        });
      }

      if (partner.acceptsMarketingContact === accepts) {
        return {
          acceptsMarketingContact: partner.acceptsMarketingContact,
          updatedAt: partner.marketingConsentUpdatedAt,
        };
      }

      const at = this.now();
      const updated = await tx.partner.update({
        where: { id: partner.id },
        data: {
          acceptsMarketingContact: accepts,
          marketingConsentUpdatedAt: at,
        },
        select: {
          acceptsMarketingContact: true,
          marketingConsentUpdatedAt: true,
        },
      });

      await this.audit.record(
        actor,
        {
          action: 'UPDATE',
          entityName: 'Partner',
          entityPublicId: partner.publicId,
          oldValues: {
            acceptsMarketingContact: partner.acceptsMarketingContact,
          },
          newValues: {
            acceptsMarketingContact: updated.acceptsMarketingContact,
          },
        },
        tx,
      );

      return {
        acceptsMarketingContact: updated.acceptsMarketingContact,
        updatedAt: updated.marketingConsentUpdatedAt,
      };
    });
  }
}
