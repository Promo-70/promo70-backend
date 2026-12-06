import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: {
    tsconfigPaths: true,
    // graphql 16 ships an ESM copy (index.mjs) and a CJS copy (index.js). Node and @nestjs/graphql
    // use the CJS one; without this alias Vite would load the ESM one for src/ and the scalars would not be recognized.
    alias: [{ find: /^graphql$/, replacement: 'graphql/index.js' }],
  },
  test: {
    globals: true,
    root: './',
    include: ['**/*.spec.ts'],
  },
});
