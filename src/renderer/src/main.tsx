import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './tw.css'
import './styles.css'
import { AuthRoot } from './auth'
import { initFx } from './fx'
import { SkyGradient } from './components/SkyGradient'

// Sign-in shows the light blossom sky; App applies the saved theme once signed in.
if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = 'light'

void initFx()


// Errors in the studio window go to the opt-in local log (the main process ignores them when it is off).
window.addEventListener('error', (e) => void window.ventriee?.errorReport(e.message, e.error?.stack ?? '').catch(() => {}))
window.addEventListener('unhandledrejection', (e) => void window.ventriee?.errorReport(String(e.reason?.message ?? e.reason), e.reason?.stack ?? '').catch(() => {}))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SkyGradient />
    <AuthRoot />
  </StrictMode>
)
