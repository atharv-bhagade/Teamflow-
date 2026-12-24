import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

function stampServiceWorkerPlugin() {
  return {
    name: 'teamflow-stamp-sw',
    closeBundle() {
      const swPath = path.resolve(process.cwd(), 'dist', 'sw.js')
      if (!fs.existsSync(swPath)) return
      const buildVersion = Date.now().toString(36)
      const content = fs.readFileSync(swPath, 'utf8')
      fs.writeFileSync(
        swPath,
        content.replace(/__TEAMFLOW_BUILD_VERSION__/g, buildVersion),
        'utf8'
      )
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), stampServiceWorkerPlugin()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
})
