import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = (env.VITE_API_TARGET || 'https://api.rinx.win').replace(/\/$/, '')

  return {
    plugins: [react()],
    base: '/',
    server: {
      port: 3002,
      proxy: {
        '/api/me': {
          target: 'http://127.0.0.1',
          bypass(_req, res) {
            res?.writeHead(200, { 'Content-Type': 'application/json' })
            res?.end(JSON.stringify({ email: env.RINX_STAFF_EMAIL || 'dev@localhost' }))
            return false
          },
        },
        '/api': {
          target: apiTarget,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ''),
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              const key = env.RINX_STAFF_API_KEY
              if (key) proxyReq.setHeader('X-RINX-STAFF-KEY', key)
            })
          },
        },
      },
    },
  }
})