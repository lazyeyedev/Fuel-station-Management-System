import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // The Excel export library is large but only downloaded when someone exports a report
    chunkSizeWarningLimit: 1000,
  },
})
