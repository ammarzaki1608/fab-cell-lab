import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/fab-cell-lab/',
  plugins: [react()],
  test: {
    environment: 'node',
    // src holds the engine; scripts holds the layer rule that guards it.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
})
