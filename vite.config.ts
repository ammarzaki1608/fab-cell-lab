import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/fab-cell-lab/',
  plugins: [react()],
  build: {
    // three.js is most of the bundle and never changes between Lab edits, so it
    // is worth its own long-lived chunk instead of one 600 kB file.
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          r3f: ['@react-three/fiber', '@react-three/drei'],
        },
      },
    },
  },
  test: {
    environment: 'node',
    // src holds the engine; scripts holds the layer rule that guards it.
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs'],
  },
})
