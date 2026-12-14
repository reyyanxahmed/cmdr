import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    testTimeout: 30_000,
    // The engine's own tests run under its own runner (npm run test:engine), not vitest.
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', 'vendor/**'],
  },
})
