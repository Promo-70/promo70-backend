import { formatGraphQLError } from './format-error.js';

describe('formatGraphQLError', () => {
  it('adds a UUID traceId and keeps code and details', () => {
    const out = formatGraphQLError({
      message: 'This field is required.',
      extensions: { code: 'VAL-001', details: { field: 'code', reason: 'REQUIRED' } },
    });
    expect(out.extensions).toMatchObject({ code: 'VAL-001', details: { field: 'code', reason: 'REQUIRED' } });
    expect(out.extensions?.traceId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('each error gets a different traceId', () => {
    const a = formatGraphQLError({ message: 'a' });
    const b = formatGraphQLError({ message: 'b' });
    expect(a.extensions?.traceId).not.toBe(b.extensions?.traceId);
  });

  it('keeps an already assigned traceId', () => {
    const out = formatGraphQLError({ message: 'x', extensions: { traceId: 'abc' } });
    expect(out.extensions?.traceId).toBe('abc');
  });
});
