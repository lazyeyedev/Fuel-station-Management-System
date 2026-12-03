import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// The backend during development. Phones on the same Wi-Fi reach the app through
// Vite (npm run dev:phone), and Vite passes /api calls on to the backend.
const API_TARGET = process.env.API_TARGET || 'http://localhost:5000'

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': { target: API_TARGET, changeOrigin: true } },
  },
  preview: {
    proxy: { '/api': { target: API_TARGET, changeOrigin: true } },
  },
  build: {
    // The Excel export library is large but only downloaded when someone exports a report
    chunkSizeWarningLimit: 1000,
  },
})
