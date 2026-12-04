import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/fab-cell-lab/',
  plugins: [react()],
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
})
