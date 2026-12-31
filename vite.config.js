import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const apiTarget = loadEnv(mode, '.', '').RESTAURANT_API_PROXY_TARGET || 'http://localhost:5181';

  // Shown on the app's sign-in screen, so an old install is easy to spot.
  const appVersion = /versionName "([^"]+)"/.exec(readFileSync('android/app/build.gradle', 'utf8'))?.[1] || '';

  return {
    define: { __APP_VERSION__: JSON.stringify(appVersion) },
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
