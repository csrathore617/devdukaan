import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api/careerpilot': {
        target: 'http://localhost:5181',
        changeOrigin: true,
      },
    },
  },
})
