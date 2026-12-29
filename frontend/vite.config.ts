import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

function pwaServiceWorker(): Plugin {
  return {
    name: 'haidass-pwa-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const bundleFiles = Object.keys(bundle).filter(
        (name) => name !== 'sw.js' && !/^model(?:-zh)?\//.test(name),
      )
      const precache = Array.from(new Set([
        './',
        './index.html',
        ...bundleFiles.map((name) => `./${name}`),
        './favicon.svg',
        './manifest.webmanifest',
        './icons/icon-192.png',
        './icons/icon-512.png',
        './icons/icon-maskable-512.png',
        './icons/apple-touch-icon.png',
        './haidass_engine.wasm',
      ]))
      const version = createHash('sha256').update(JSON.stringify(precache)).digest('hex').slice(0, 12)
      const template = readFileSync(fileURLToPath(new URL('./src/service-worker.template.js', import.meta.url)), 'utf8')
      const source = template
        .replace('__PRECACHE__', JSON.stringify(precache))
        .replace('__VERSION__', JSON.stringify(version))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), pwaServiceWorker()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    outDir: '../web',
    emptyOutDir: true,
  },
})
