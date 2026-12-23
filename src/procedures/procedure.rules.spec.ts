import { expectValidationError } from '../common/testing/expect-validation-error.js';
import {
  canAccessProcedureDocument,
  filterAuthorizedCitations,
  procedurePage,
  validateAskProcedureText,
  validateProcedureFilter,
} from './procedure.rules.js';

describe('procedure.rules', () => {
  it('validates filter fields and pagination bounds', async () => {
    expect(
      validateProcedureFilter({
        docType: 'operational_procedure',
        search: '  garantías ',
        code: ' PROC-01 ',
      }),
    ).toEqual({
      docType: 'OPERATIONAL_PROCEDURE',
      search: 'garantías',
      code: 'PROC-01',
    });

    await expectValidationError(
      Promise.resolve().then(() => validateProcedureFilter({ docType: 'UNKNOWN' })),
      'docType',
      'INVALID',
    );
    await expectValidationError(
      Promise.resolve().then(() => procedurePage(-1, 10)),
      'skip',
      'INVALID',
    );
    await expectValidationError(
      Promise.resolve().then(() => procedurePage(0, 501)),
      'take',
      'INVALID',
    );
    expect(procedurePage(undefined, undefined)).toEqual({ skip: 0, take: 50 });
  });

  it('validates assistant question text', async () => {
    expect(validateAskProcedureText('  ¿Cómo aplicar devolución?  ')).toBe(
      '¿Cómo aplicar devolución?',
    );
    await expectValidationError(
      Promise.resolve().then(() => validateAskProcedureText('   ')),
      'text',
      'REQUIRED',
    );
    await expectValidationError(
      Promise.resolve().then(() => validateAskProcedureText('a'.repeat(2001))),
      'text',
      'INVALID',
    );
  });

  it('enforces row-level access rules for current, role-scoped, and unassigned documents', () => {
    const vendorRoles = new Set<bigint>([2n]);

    // Non-current documents are never visible, even to managers
    expect(canAccessProcedureDocument({ isCurrent: false, roleIds: [2n] }, vendorRoles, true)).toBe(false);

    // Document with no role access rows is visible ONLY to managers
    expect(canAccessProcedureDocument({ isCurrent: true, roleIds: [] }, vendorRoles, false)).toBe(false);
    expect(canAccessProcedureDocument({ isCurrent: true, roleIds: [] }, vendorRoles, true)).toBe(true);

    // Role-authorized document is visible to matching role, hidden from others
    expect(canAccessProcedureDocument({ isCurrent: true, roleIds: [2n, 3n] }, vendorRoles, false)).toBe(true);
    expect(canAccessProcedureDocument({ isCurrent: true, roleIds: [4n] }, vendorRoles, false)).toBe(false);
    expect(canAccessProcedureDocument({ isCurrent: true, roleIds: [4n] }, vendorRoles, true)).toBe(true);
  });

  it('revalidates and deduplicates citations against authorized chunks only (RT-03)', () => {
    const authorized = new Map([
      [
        'chunk-ok',
        {
          knowledgeChunkPublicId: 'chunk-ok',
          documentId: 10n,
          documentPublicId: 'doc-10',
          code: 'PROC-10',
          title: 'Recepción de mercancía',
          version: '1.0',
          page: 2,
          section: 'Paso 3',
        },
      ],
    ]);

    const filtered = filterAuthorizedCitations(
      [
        { knowledgeChunkPublicId: 'chunk-ok', page: 2, section: 'Paso 3' },
        { knowledgeChunkPublicId: 'chunk-ok', page: 2, section: 'Paso 3' },
        { knowledgeChunkPublicId: 'chunk-restricted', page: 1, section: 'Secreto' },
      ],
      authorized,
    );

    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toMatchObject({
      knowledgeChunkPublicId: 'chunk-ok',
      code: 'PROC-10',
      version: '1.0',
      page: 2,
      section: 'Paso 3',
    });
  });
});
