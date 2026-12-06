import { Kind } from 'graphql';
import { BigIntScalar, DecimalScalar } from './scalars.js';

describe('BigIntScalar', () => {
  it('serializes bigint as a string', () => {
    expect(BigIntScalar.serialize(9007199254740993n)).toBe('9007199254740993');
  });

  it('accepts a string or an integer and returns a bigint', () => {
    expect(BigIntScalar.parseValue('42')).toBe(42n);
    expect(BigIntScalar.parseValue(7)).toBe(7n);
    expect(BigIntScalar.parseLiteral({ kind: Kind.STRING, value: '9007199254740993' })).toBe(9007199254740993n);
  });

  it('rejects values that are not integers', () => {
    expect(() => BigIntScalar.parseValue('1.5')).toThrow('Invalid BigInt');
    expect(() => BigIntScalar.parseValue('abc')).toThrow('Invalid BigInt');
    expect(() => BigIntScalar.parseValue(1.5)).toThrow('Invalid BigInt');
  });
});

describe('DecimalScalar', () => {
  it('serializes as a string without losing precision', () => {
    expect(DecimalScalar.serialize({ toString: () => '1250.50' })).toBe('1250.50');
  });

  it('accepts numbers and numeric strings', () => {
    expect(DecimalScalar.parseValue('18.25')).toBe('18.25');
    expect(DecimalScalar.parseLiteral({ kind: Kind.FLOAT, value: '0.5' })).toBe('0.5');
  });

  it('rejects non-numeric strings', () => {
    expect(() => DecimalScalar.parseValue('12,5')).toThrow('Invalid Decimal');
  });
});
