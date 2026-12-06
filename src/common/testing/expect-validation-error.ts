import { GraphQLError } from 'graphql';

/** Asserts the promise rejects with the contract VAL-001 error (PL-04). */
export async function expectValidationError(promise: Promise<unknown>, field: string, reason: string) {
  const error = await promise.then(
    () => {
      throw new Error('expected a VAL-001 error');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(GraphQLError);
  expect((error as GraphQLError).extensions).toMatchObject({ code: 'VAL-001', details: { field, reason } });
}
