import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./apps/web/src', import.meta.url)),
      'next/font/google': fileURLToPath(new URL('./tests/mocks/next-font-google.ts', import.meta.url)),
      'next/font/local': fileURLToPath(new URL('./tests/mocks/next-font-local.ts', import.meta.url)),
    },
  },
  test: {
    include: ['tests/**/*.test.ts', 'packages/**/*.test.ts'],
    exclude: ['tests/e2e/**', 'node_modules/**'],
    testTimeout: 45000,
    fileParallelism: false,
  },
});
