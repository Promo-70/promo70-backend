import { buildSchema, type FragmentDefinitionNode, Kind, parse, validate } from 'graphql';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@nestjs/i18n', () => ({
  t: (key: string, options?: { args?: Record<string, unknown> }) =>
    `${key} ${JSON.stringify(options?.args ?? {})}`,
}));

const { graphqlLimitsRule, measureOperation } = await import('./graphql-limits.js');

const schema = buildSchema(`
  type Node { id: ID! name: String child: Node }
  type Query { node: Node nodes: [Node!]! }
`);

function measure(source: string) {
  const document = parse(source);
  const fragments: Record<string, FragmentDefinitionNode> = {};
  for (const d of document.definitions)
    if (d.kind === Kind.FRAGMENT_DEFINITION) fragments[d.name.value] = d;
  const operation = document.definitions.find((d) => d.kind === Kind.OPERATION_DEFINITION)!;
  return measureOperation(operation as never, fragments);
}

describe('measureOperation', () => {
  it('counts depth, fields and aliases, expanding fragments', () => {
    expect(
      measure(`
        query { a: node { id child { ...F } } nodes { name } }
        fragment F on Node { id child { b: name } }
      `),
    ).toEqual({ depth: 4, fields: 8, aliases: 2 });
  });

  it('skips introspection fields', () => {
    expect(measure('{ __typename __schema { types { name } } node { id } }')).toEqual({
      depth: 2,
      fields: 2,
      aliases: 0,
    });
  });

  it('stops on a fragment cycle instead of looping', () => {
    const result = measure(`
      { node { ...A } }
      fragment A on Node { child { ...B } }
      fragment B on Node { child { ...A } }
    `);
    expect(result.depth).toBeGreaterThan(0);
  });
});

describe('graphqlLimitsRule', () => {
  const rule = graphqlLimitsRule({ maxDepth: 3, maxFields: 5, maxAliases: 1 });
  const errors = (source: string) => validate(schema, parse(source), [rule]).map((e) => e.message);

  it('accepts an operation within every limit', () => {
    expect(errors('{ node { id child { id } } }')).toEqual([]);
  });

  it('rejects a deep operation', () => {
    expect(errors('{ node { child { child { id } } } }')).toEqual([
      'errors.security.queryTooDeep {"actual":4,"limit":3}',
    ]);
  });

  it('rejects too many fields and aliases', () => {
    expect(errors('{ a: node { id name } b: node { id name } }')).toEqual([
      'errors.security.queryTooManyFields {"actual":6,"limit":5}',
      'errors.security.queryTooManyAliases {"actual":2,"limit":1}',
    ]);
  });
});
