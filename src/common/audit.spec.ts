import { GraphQLError } from 'graphql';
import { auditActor } from './audit.js';

describe('auditActor', () => {
  it('requires a signed-in user', () => {
    const error = (() => {
      try {
        auditActor(null);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions.code).toBe('UNAUTHENTICATED');
  });

  it('takes the trace id from x-request-id, then traceparent, else a new UUID', () => {
    const user = { id: 3n };
    expect(
      auditActor(user, { req: { headers: { 'x-request-id': 'req-42' } } }),
    ).toEqual({ userId: 3n, traceId: 'req-42' });
    const traceparent =
      '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    expect(
      auditActor(user, { req: { headers: { traceparent } } }).traceId,
    ).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(
      auditActor(user, {
        req: { headers: { 'x-request-id': 'bad id with spaces' } },
      }).traceId,
    ).toMatch(/^[0-9a-f-]{36}$/);
    expect(auditActor(user).traceId).toMatch(/^[0-9a-f-]{36}$/);
  });
});
