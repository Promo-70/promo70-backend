import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';

/**
 * Ids are bigint in Postgres. JSON has no bigint, so they travel as strings
 * ("123"); an integer is also accepted as input.
 */
export const BigIntScalar = new GraphQLScalarType({
  name: 'BigInt',
  description: '64-bit integer. Sent as a string, e.g. "42".',
  serialize: (value) => {
    if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'string') return value.toString();
    throw new GraphQLError('Invalid BigInt');
  },
  parseValue: (value) => toBigInt(value),
  parseLiteral: (ast) => {
    if (ast.kind === Kind.INT || ast.kind === Kind.STRING) return toBigInt(ast.value);
    throw new GraphQLError('BigInt must be an integer or a string containing an integer');
  },
});

function toBigInt(value: unknown): bigint {
  if (typeof value === 'bigint') return value;
  if ((typeof value === 'number' && Number.isInteger(value)) || (typeof value === 'string' && /^-?\d+$/.test(value))) {
    return BigInt(value);
  }
  throw new GraphQLError(`Invalid BigInt: ${String(value)}`);
}

/**
 * Amounts and quantities (decimal in Postgres). Sent as strings to avoid losing precision: "1250.50".
 */
export const DecimalScalar = new GraphQLScalarType({
  name: 'Decimal',
  description: 'Exact decimal number, sent as a string, e.g. "1250.50".',
  serialize: (value) => (value === null || value === undefined ? value : String(value)),
  parseValue: (value) => toDecimalString(value),
  parseLiteral: (ast) => {
    if (ast.kind === Kind.INT || ast.kind === Kind.FLOAT || ast.kind === Kind.STRING) return toDecimalString(ast.value);
    throw new GraphQLError('Decimal must be a number or a numeric string');
  },
});

function toDecimalString(value: unknown): string {
  const text = String(value);
  if (/^-?\d+(\.\d+)?$/.test(text)) return text;
  throw new GraphQLError(`Invalid Decimal: ${text}`);
}
