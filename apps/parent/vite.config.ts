import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const rootEnvDir = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig(({ mode }) => {
  // Read root .env (PARENT_PORT / PARENT_HOST / BACKEND_PORT / BACKEND_TARGET / VITE_APP_BASE);
  // explicit shell process.env always takes precedence over dotenv values.
  const env = { ...loadEnv(mode, rootEnvDir, ''), ...process.env }
  const backendPort = env.BACKEND_PORT || '8001'
  const backendTarget = env.BACKEND_TARGET || `http://127.0.0.1:${backendPort}`

  return {
    base: env.VITE_APP_BASE || '/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@parent': fileURLToPath(new URL('./src', import.meta.url)),
        '@teacher-desk/shared': fileURLToPath(
          new URL('../../packages/shared/src/index.ts', import.meta.url),
        ),
        '@teacher-desk/ui': fileURLToPath(new URL('../../packages/ui/src/index.ts', import.meta.url)),
        '@teacher-desk/i18n': fileURLToPath(
          new URL('../../packages/i18n/src/index.ts', import.meta.url),
        ),
      },
    },
    server: {
      host: env.PARENT_HOST || '0.0.0.0',
      port: Number(env.PARENT_PORT) || 5174,
      allowedHosts: ['.cpolar.top', '.cpolar.cn', '.cpolar.io'],
      proxy: {
        '/api': {
          target: backendTarget,
          changeOrigin: true,
          // Forward client IP (X-Forwarded-For): parent rate limiting depends on it.
          xfwd: true,
        },
      },
    },
    build: {
      outDir: 'dist',
    },
  }
})
