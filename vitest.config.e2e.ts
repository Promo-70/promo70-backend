import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
    // graphql 16 ships an ESM copy (index.mjs) and a CJS copy (index.js). Node and @nestjs/graphql
    // use the CJS one; without this alias Vite would load the ESM one for src/ and the scalars would not be recognized.
    alias: [{ find: /^graphql$/, replacement: 'graphql/index.js' }],
  },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // Agent worktrees carry copies of the specs.
    exclude: ['**/node_modules/**', '**/.claude/**'],
    // Every spec boots AppModule and seeds rows on the shared Dev database, which can take longer
    // than the 10 s default; specs that need more pass their own timeout.
    hookTimeout: 120_000,
  },
});
