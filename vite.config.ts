import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __CRUNCHCALL_VERSION__: JSON.stringify(pkg.version),
  },
  // Bind IPv4 so Electron's default http://127.0.0.1:5173 URL can load.
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: {
      '/api/account': {
        target: 'https://nnanwekmhkxcwxrbhtld.supabase.co',
        changeOrigin: true,
        rewrite: (path) => `/functions/v1/billing${path}`,
      },
      '/api/checkout': {
        target: 'https://nnanwekmhkxcwxrbhtld.supabase.co',
        changeOrigin: true,
        rewrite: (path) => `/functions/v1/billing${path}`,
      },
      '/api/auth/magic-link': {
        target: 'https://nnanwekmhkxcwxrbhtld.supabase.co',
        changeOrigin: true,
        rewrite: () => `/functions/v1/billing/api/auth/magic-link`,
      },
      '/api/meetings': {
        target: 'https://nnanwekmhkxcwxrbhtld.supabase.co',
        changeOrigin: true,
        rewrite: (path) => `/functions/v1/meetings${path}`,
      },
    },
  },
})
