import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
const path = (p: string) => fileURLToPath(new URL(p, import.meta.url))
export default defineConfig({
  test: { testTimeout: 20000, exclude: ['**/node_modules/**', 'e2e/**'] },
  resolve: { alias: { '@': path('./src'), 'server-only': path('./tests/empty.ts') } },
})
