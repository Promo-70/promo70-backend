import { GraphQLError } from 'graphql';
import { Prisma } from '../generated/prisma/client.js';
import type { I18nContext } from '@nestjs/i18n';
import { createI18nContext } from '../i18n/testing/i18n-context.js';
import { expectValidationError } from '../common/testing/expect-validation-error.js';
import type { AuditAction } from '../common/audit.js';
import {
  AUDIT_ACTIONS,
  auditPage,
  normalizeAuditPayload,
  validateAuditEntry,
  validateAuditFilter,
} from './audit.rules.js';

const VALID_UUID = '01950000-0000-7000-8000-000000000001';

describe('audit.rules', () => {
  let i18n: I18nContext;

  beforeAll(async () => {
    i18n = await createI18nContext();
  });

  describe('normalizeAuditPayload', () => {
    it('converts Prisma.Decimal, BigInt, and Date to JSON-safe strings and returns DbNull for null/undefined', () => {
      expect(normalizeAuditPayload(null)).toBe(Prisma.DbNull);
      expect(normalizeAuditPayload(undefined)).toBe(Prisma.DbNull);

      const when = new Date('2026-12-22T12:00:00.000Z');
      const normalized = normalizeAuditPayload({
        id: 42n,
        priceUsd: new Prisma.Decimal('19.95'),
        createdAt: when,
        nested: [{ qty: 3n, amount: new Prisma.Decimal('59.85') }],
      });

      expect(normalized).toEqual({
        id: '42',
        priceUsd: '19.95',
        createdAt: '2026-12-22T12:00:00.000Z',
        nested: [{ qty: '3', amount: '59.85' }],
      });
    });

    it('recursively strips secret fields (password_hash, tokens, secrets) from payloads', () => {
      const normalized = normalizeAuditPayload({
        username: 'admin',
        password_hash: '$scrypt$secret',
        passwordHash: '$scrypt$secret2',
        password: 'plain',
        refreshToken: 'rt-secret',
        token_hash: 'hash-secret',
        nested: {
          api_key: 'sk_live_123',
          fcmToken: 'fcm-secret',
          safe: 'visible',
        },
      });

      expect(normalized).toEqual({
        username: 'admin',
        nested: { safe: 'visible' },
      });
    });
  });

  describe('validateAuditEntry', () => {
    it('requires a non-empty reason for CANCEL, APPROVE and REJECT (RN-18)', async () => {
      for (const action of ['CANCEL', 'APPROVE', 'REJECT'] as const) {
        await expectValidationError(
          Promise.resolve().then(() =>
            validateAuditEntry({
              action,
              entityName: 'Sale',
              entityPublicId: VALID_UUID,
            }),
          ),
          'reason',
          'REQUIRED',
        );

        expect(() =>
          validateAuditEntry({
            action,
            entityName: 'Sale',
            entityPublicId: VALID_UUID,
            reason: 'Decidido por gerencia',
          }),
        ).not.toThrow();
      }
    });

    it('records CONFIRM without a reason', () => {
      for (const action of ['CONFIRM'] as const) {
        expect(() =>
          validateAuditEntry({
            action,
            entityName: 'Purchase',
            entityPublicId: VALID_UUID,
            reason: null,
          }),
        ).not.toThrow();
      }
    });

    it('allows optional reason on CREATE/UPDATE/DELETE/LOGIN and rejects non-UUID entityPublicId', async () => {
      expect(() =>
        validateAuditEntry({
          action: 'CREATE',
          entityName: 'Product',
          entityPublicId: VALID_UUID,
        }),
      ).not.toThrow();

      // A malformed public id is a caller bug: internal error, not VAL-001 for the user.
      let thrown: unknown;
      try {
        validateAuditEntry({
          action: 'UPDATE',
          entityName: 'Product',
          entityPublicId: 'not-a-uuid',
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(Error);
      expect(thrown).not.toBeInstanceOf(GraphQLError);
    });
  });

  describe('AUDIT_ACTIONS', () => {
    it('lists every AuditAction, CONFIRM included', () => {
      const expected: AuditAction[] = [
        'CREATE',
        'UPDATE',
        'DELETE',
        'CANCEL',
        'APPROVE',
        'REJECT',
        'LOGIN',
        'PUBLISH',
        'IMPORT',
        'CONFIRM',
      ];
      expect([...AUDIT_ACTIONS].sort()).toEqual([...expected].sort());
    });
  });

  describe('validateAuditFilter & auditPage', () => {
    const from = new Date('2026-12-01T00:00:00Z');
    const to = new Date('2026-12-15T00:00:00Z');

    it('accepts a valid filter within 31 days', () => {
      const valid = validateAuditFilter({
        from,
        to,
        userId: 7n,
        action: 'login',
        entityName: 'User',
        entityPublicId: VALID_UUID,
      });
      expect(valid).toEqual({
        from,
        to,
        userId: 7n,
        action: 'LOGIN',
        entityName: 'User',
        entityPublicId: VALID_UUID,
      });
    });

    it('rejects inverted date ranges and ranges exceeding 31 days with localized VAL-001 errors', async () => {
      const inverted = await i18n.run('es', () =>
        Promise.resolve()
          .then((): never => {
            validateAuditFilter({ from: to, to: from });
            throw new Error('expected a validation error');
          })
          .catch(
            (e: unknown) =>
              e as { message: string; extensions: Record<string, unknown> },
          ),
      );
      expect(inverted.extensions).toEqual({
        code: 'VAL-001',
        details: { field: 'to', reason: 'INVALID' },
      });
      expect(inverted.message).toContain('anterior o igual');

      const tooLong = new Date(from.getTime() + 32 * 86_400_000);
      const rangeErr = await i18n.run('es', () =>
        Promise.resolve()
          .then((): never => {
            validateAuditFilter({ from, to: tooLong });
            throw new Error('expected a validation error');
          })
          .catch(
            (e: unknown) =>
              e as { message: string; extensions: Record<string, unknown> },
          ),
      );
      expect(rangeErr.extensions).toEqual({
        code: 'VAL-001',
        details: { field: 'to', reason: 'INVALID' },
      });
      expect(rangeErr.message).toContain('31 días');
    });

    it('rejects non-UUID entityPublicId, invalid action, and out-of-bounds pagination', async () => {
      await expectValidationError(
        Promise.resolve().then(() =>
          validateAuditFilter({ from, to, entityPublicId: 'bad' }),
        ),
        'entityPublicId',
        'INVALID',
      );
      await expectValidationError(
        Promise.resolve().then(() =>
          validateAuditFilter({ from, to, action: 'BOGUS' }),
        ),
        'action',
        'INVALID',
      );
      await expectValidationError(
        Promise.resolve().then(() => auditPage(-1, 10)),
        'skip',
        'INVALID',
      );
      await expectValidationError(
        Promise.resolve().then(() => auditPage(0, 501)),
        'take',
        'INVALID',
      );
      expect(auditPage(undefined, undefined)).toEqual({ skip: 0, take: 50 });
    });
  });
});
