import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const ORT_DIR = fileURLToPath(new URL('./node_modules/onnxruntime-web/dist/', import.meta.url))
const ORT_FILES = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
] as const

function pwaServiceWorker(): Plugin {
  return {
    name: 'haidass-pwa-service-worker',
    configureServer(server) {
      server.middlewares.use('/ort/', (req, res, next) => {
        const name = (req.url || '').split('?')[0].replace(/^\/+/, '')
        if (!ORT_FILES.includes(name as (typeof ORT_FILES)[number])) return next()
        try {
          res.setHeader(
            'Content-Type',
            extname(name) === '.wasm' ? 'application/wasm' : 'text/javascript',
          )
          res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
          res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
          res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
          res.end(readFileSync(join(ORT_DIR, name)))
        } catch {
          next()
        }
      })
    },
    generateBundle(_options, bundle) {
      for (const file of ORT_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `ort/${file}`,
          source: readFileSync(join(ORT_DIR, file)),
        })
      }
      for (const name of Object.keys(bundle)) {
        if (/^assets\/ort-wasm-simd-threaded\..*\.wasm$/.test(name)) delete bundle[name]
      }
      const bundleFiles = Object.keys(bundle).filter(
        (name) => name !== 'sw.js' && !/^model/.test(name),
      )
      const precache = Array.from(new Set([
        './',
        './index.html',
        ...bundleFiles.map((name) => `./${name}`),
        ...ORT_FILES.map((name) => `./ort/${name}`),
        './favicon.svg',
        './manifest.webmanifest',
        './icons/icon-192.png',
        './icons/icon-512.png',
        './icons/icon-maskable-512.png',
        './icons/apple-touch-icon.png',
        './haidass_engine.wasm',
        './haidass_agent_runtime.wasm',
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
