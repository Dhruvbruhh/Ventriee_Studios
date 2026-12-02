import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { surface } from './lib/surface'

// Set once at boot so signed-in screens get the right title too; the app landing sets its own.
if (surface !== 'app') document.title = surface === 'dashboard' ? 'Ventriee — Agency Dashboard' : 'Ventriee — Workspace'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
