import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

const resolveFromRoot = (relativePath: string): string =>
  fileURLToPath(new URL(relativePath, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      '@web': resolveFromRoot('./apps/web/src'),
      '@parent': resolveFromRoot('./apps/parent/src'),
      '@teacher-desk/ui': resolveFromRoot('./packages/ui/src/index.ts'),
      '@teacher-desk/shared': resolveFromRoot('./packages/shared/src/index.ts'),
      '@teacher-desk/i18n': resolveFromRoot('./packages/i18n/src/index.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // userEvent relies on real 0ms timers per keystroke; cap thread fan-out on high-core dev
    // machines and allow headroom for v8-instrumented full-suite runs (CI runners have 4 vCPUs).
    testTimeout: 15000,
    poolOptions: {
      threads: {
        minThreads: 1,
        maxThreads: 4,
      },
    },
    css: false,
    setupFiles: ['./tests/frontend/setup.tsx'],
    include: [
      'packages/**/*.{test,spec}.{ts,tsx}',
      'apps/**/*.{test,spec}.{ts,tsx}',
      'tests/frontend/**/*.{test,spec}.{ts,tsx}',
      'scripts/**/*.{test,spec}.{ts,tsx}',
    ],
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      'release-dist/**',
      '.venv/**',
      '.package-staging/**',
      '.package-cache/**',
    ],
    reporters: ['default', 'junit'],
    outputFile: {
      junit: './junit-frontend.xml',
    },
    coverage: {
      provider: 'v8',
      // `all: false` avoids Vitest 2 Windows duplicate file keys (`d:\...` vs `D:\...`) from glob enumeration.
      all: false,
      include: ['packages/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}'],
      reportsDirectory: './coverage',
      reporter: ['text', 'json', 'json-summary', 'html'],
      exclude: [
        '**/*.{test,spec}.{ts,tsx}',
        '**/*.d.ts',
        'packages/i18n/src/locales/**',
      ],
      // Per-file glob thresholds for shared packages. App-level aggregate thresholds (apps/web
      // 95/95/90/80, apps/parent 95/95/90/70) are enforced by scripts/check_coverage_thresholds.mjs,
      // which `npm run test:coverage` chains right after `vitest run --coverage`.
      thresholds: {
        'packages/shared/src/**/*.ts': {
          lines: 80,
          functions: 80,
          statements: 80,
          branches: 75,
        },
        'packages/i18n/src/**/*.ts': {
          lines: 80,
          functions: 80,
          statements: 80,
          branches: 75,
        },
      },
    },
  },
})
