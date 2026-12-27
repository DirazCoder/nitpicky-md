import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts', 'tests/**/*.test-d.ts', 'tests/**/*.bench.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // spec suites are big; keep the noise down unless we ask for it
    reporters: 'default',
    env: {
      // fuzz iteration count, overridable: FUZZ_CASES=100000 npm run fuzz
      FUZZ_CASES: process.env.FUZZ_CASES ?? '2000',
    },
    // coverage mirrors the temporal-fmt pipeline: this suite must cover src/
    // on its own; `npx vitest run --coverage` enforces the 100% thresholds
    // below. While iterating on one module, scope the run, e.g.:
    //   npx vitest run tests/unit/trace.spec.ts \
    //     --coverage --coverage.include='src/trace.ts'
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      // src/index.ts is pure re-exports: after the vite transform it has no
      // coverable statements, so v8 records it as 0% despite tests importing
      // it (tests/unit/entry.spec.ts exercises every export)
      exclude: ['src/index.ts', 'coverage/**', 'dist/**'],
      reporter: ['text', 'text-summary'],
      thresholds: {
        statements: 100,
        branches: 100,
        functions: 100,
        lines: 100,
      },
    },
  },
})
