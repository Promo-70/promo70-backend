import { GraphQLError } from 'graphql';
import { expectValidationError } from './testing/expect-validation-error.js';
import { decimal, optionalText, requireAuthor, requiredText } from './input.js';

const fail = (fn: () => unknown) => Promise.resolve().then(fn);

describe('requiredText', () => {
  it('trims the value', () => {
    expect(requiredText('name', '  Frenos ', 150)).toBe('Frenos');
  });

  it.each([undefined, null, '', '   '])('answers REQUIRED for %j', async (value) => {
    await expectValidationError(fail(() => requiredText('name', value, 150)), 'name', 'REQUIRED');
  });

  it('answers INVALID above the maximum length', async () => {
    await expectValidationError(fail(() => requiredText('name', 'x'.repeat(151), 150)), 'name', 'INVALID');
  });
});

describe('optionalText', () => {
  it('keeps undefined (not sent) apart from null (cleared)', () => {
    expect(optionalText('notes', undefined, 10)).toBeUndefined();
    expect(optionalText('notes', null, 10)).toBeNull();
    expect(optionalText('notes', '  ', 10)).toBeNull();
    expect(optionalText('notes', ' a ', 10)).toBe('a');
  });

  it('answers INVALID above the maximum length', async () => {
    await expectValidationError(fail(() => optionalText('notes', 'x'.repeat(11), 10)), 'notes', 'INVALID');
  });
});

describe('decimal', () => {
  const money = { scale: 2, precision: 18, min: 0 };

  it('normalizes a valid amount', () => {
    expect(decimal('priceUsd', '25.5', money)).toBe('25.5');
    expect(decimal('priceUsd', '0', money)).toBe('0');
  });

  it.each([
    ['too many decimals', '1.234'],
    ['below the minimum', '-1'],
    ['too many digits', '1'.repeat(17)],
    ['not a number', 'abc'],
  ])('answers INVALID for %s', async (_, value) => {
    await expectValidationError(fail(() => decimal('priceUsd', value, money)), 'priceUsd', 'INVALID');
  });

  it('honours an exclusive minimum', async () => {
    const pct = { scale: 2, precision: 6, greaterThan: -100 };
    expect(decimal('pct', '-99.99', pct)).toBe('-99.99');
    await expectValidationError(fail(() => decimal('pct', '-100', pct)), 'pct', 'INVALID');
    await expectValidationError(fail(() => decimal('pct', '10000', pct)), 'pct', 'INVALID');
  });
});

describe('requireAuthor', () => {
  it('returns the signed-in user id', () => {
    expect(requireAuthor({ id: 7n })).toBe(7n);
  });

  it('answers UNAUTHENTICATED without a user', () => {
    try {
      requireAuthor(null);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(GraphQLError);
      expect((error as GraphQLError).extensions.code).toBe('UNAUTHENTICATED');
    }
  });
});
