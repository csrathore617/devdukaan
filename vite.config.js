import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const apiTarget = loadEnv(mode, '.', '').RESTAURANT_API_PROXY_TARGET || 'http://localhost:5181';

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api/careerpilot': {
          target: apiTarget,
          changeOrigin: true,
        },
        '/api/restaurant': {
          target: apiTarget,
          changeOrigin: true,
        },
        '/api/admin': {
          target: apiTarget,
          changeOrigin: true,
        },
      },
    },
  };
})
