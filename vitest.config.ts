import { defineConfig, defaultExclude } from 'vitest/config'
import { transformWithEsbuild } from 'vite'
import path from 'path'

/**
 * Active quarantine only. The 12 historical suites were restored after
 * application certification 47561185525 (608f7195): 110/110 passed.
 * No suite may be added without a documented defect and release decision.
 */
const QUARANTINED_SUITES: string[] = []

const runQuarantined = process.env.HARBOURVIEW_RUN_QUARANTINED === '1'

/**
 * True when the caller named specific test files, e.g.
 * `npx vitest run tests/clinical/evidenceV11Operations.test.ts`.
 *
 * The quarantine must never apply to those invocations. `exclude` is global,
 * so without this check a workflow that explicitly requests a quarantined file
 * either has it silently dropped from a multi-file run — still exiting 0, so
 * the gate goes green having tested less than it asked for — or fails outright
 * with "No test files found" when it is the only file requested. Explicitly selected suites must remain runnable, so the quarantine
 * is scoped to the bare `npm test` gate and nothing else.
 */
const hasExplicitFileFilter = process.argv
  .slice(2)
  .some((arg) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(arg) || arg.startsWith('tests/'))

const applyQuarantine = !runQuarantined && !hasExplicitFileFilter

export default defineConfig({
  plugins: [
    {
      name: 'vitest-pre-tsx-transform',
      enforce: 'pre',
      async transform(code: string, id: string) {
        if (!id.endsWith('.tsx') && !id.endsWith('.jsx')) return
        if (id.includes('/node_modules/')) return
        return transformWithEsbuild(code, id, {
          loader: 'tsx',
          jsx: 'automatic',
          jsxImportSource: 'react',
        })
      },
    },
  ],
  test: {
    environment: 'node',
    globals: false,
    exclude: [
      ...defaultExclude,
      '.claude/**',
      'tests/e2e/**',
      'tests/scripts/*.test.mjs',
      // These Node test runner contracts execute separately in recovery CI.
      'tests/recovery/*_contract.test.mjs',
      'supabase/functions/**/*.test.ts',
      ...(applyQuarantine ? QUARANTINED_SUITES : []),
    ],
    setupFiles: ['./tests/setup.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
      'server-only': path.resolve(__dirname, '__mocks__/server-only.ts'),
    },
  },
})
