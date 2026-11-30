import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import CycleAlternativesPage from './pages/CycleAlternativesPage.tsx'

function Root() {
  const [hash, setHash] = useState(() => window.location.hash)

  useEffect(() => {
    const onHash = () => setHash(window.location.hash)
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Stay on alternatives for #/cycle-alternatives and in-page #alt-* anchors
  const page = hash.replace(/^#\/?/, '').split('?')[0]
  const onAlts =
    page === 'cycle-alternatives' ||
    page === 'alternatives' ||
    page.startsWith('alt-') ||
    page.startsWith('cycle-alternatives/')
  if (onAlts) {
    return <CycleAlternativesPage />
  }
  return <App />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
