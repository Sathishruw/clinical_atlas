import { defineConfig } from 'vitest/config'

const port = Number(process.env.CLASSIC_ATLAS_PORT ?? 5198)

export default defineConfig({
  server: { port },
  preview: { port },
  test: { include: ['src/**/*.test.ts'] },
})
