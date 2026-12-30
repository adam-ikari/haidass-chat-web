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

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const swUrl = new URL('./sw.js', document.baseURI).href
    navigator.serviceWorker.register(swUrl, { updateViaCache: 'none' }).catch(() => {
      // PWA shell caching is optional; ignore registration failures.
    })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
