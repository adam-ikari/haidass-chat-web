import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Removed trusted-project feature: remove any encrypted vault left by builds
// that exposed it, so no orphaned private-key material stays in localStorage.
try {
  localStorage.removeItem('hd-trust-vault-v1')
} catch {
  // storage disabled
}

const COI_RELOAD_KEY = 'hd-coi-reload'
const COI_MAX_RELOADS = 2

async function ensureServiceWorkerIsolation(): Promise<void> {
  const swUrl = new URL('./sw.js', document.baseURI).href
  let reloads = 0
  try {
    reloads = Number(sessionStorage.getItem(COI_RELOAD_KEY) || '0') || 0
  } catch {
    // storage disabled: never risk a reload loop
    return
  }
  if (window.crossOriginIsolated) {
    try {
      sessionStorage.removeItem(COI_RELOAD_KEY)
    } catch {
      // ignore
    }
  }
  const registration = await navigator.serviceWorker.register(swUrl, {
    updateViaCache: 'none',
  })
  if (window.crossOriginIsolated || reloads >= COI_MAX_RELOADS) return
  await registration.update().catch(() => {})
  let reloading = false
  const reloadOnce = () => {
    if (reloading || window.crossOriginIsolated) return
    reloading = true
    try {
      sessionStorage.setItem(COI_RELOAD_KEY, String(reloads + 1))
    } catch {
      return
    }
    window.location.reload()
  }
  const pending = registration.installing ?? registration.waiting
  if (!navigator.serviceWorker.controller || (pending && pending.state !== 'activated')) {
    navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, { once: true })
    pending?.addEventListener('statechange', () => {
      if (pending.state === 'activated') reloadOnce()
    })
    window.setTimeout(reloadOnce, 2500)
    return
  }
  reloadOnce()
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    ensureServiceWorkerIsolation().catch(() => {
      // PWA shell caching and WASM threads are optional; ignore registration failures.
    })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
