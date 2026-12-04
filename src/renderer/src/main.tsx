import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import './tw.css'
import './styles.css'
import { AuthRoot } from './auth'
import { initFx } from './fx'
import { SkyGradient } from './components/SkyGradient'
import { useStore } from './store'
import { normaliseBackground } from '../../shared/background'
import BackgroundPaths from './components/kokonutui/background-paths'
import CausticsBackground from './components/kokonutui/caustics-background'
import DrapeBackground from './components/kokonutui/drape-background'
import DotField from './components/kokonutui/dot-field'
import FlowField from './components/kokonutui/flow-field'
import HalftoneBackground from './components/kokonutui/halftone-background'
import InkBackground from './components/kokonutui/ink-background'
import RainGlassBackground from './components/kokonutui/rain-glass-background'
import TopoBackground from './components/kokonutui/topo-background'

// Sign-in shows the light blossom sky; App applies the saved theme once signed in.
if (!document.documentElement.dataset.theme) document.documentElement.dataset.theme = 'light'

void initFx()


// Errors in the studio window go to the opt-in local log (the main process ignores them when it is off).
window.addEventListener('error', (e) => void window.ventriee?.errorReport(e.message, e.error?.stack ?? '').catch(() => {}))
window.addEventListener('unhandledrejection', (e) => void window.ventriee?.errorReport(String(e.reason?.message ?? e.reason), e.reason?.stack ?? '').catch(() => {}))

/** KokonutUI background components, keyed by their Background preset id (background.ts). */
const BACKGROUND_COMPONENTS: Record<string, ComponentType<{ className?: string; children?: React.ReactNode }>> = {
  paths: BackgroundPaths,
  caustics: CausticsBackground,
  drape: DrapeBackground,
  dots: DotField,
  flow: FlowField,
  halftone: HalftoneBackground,
  ink: InkBackground,
  'rain-glass': RainGlassBackground,
  topo: TopoBackground
}

/** The full-window live background: the KokonutUI component for its preset, else the sky. */
function AppBackground() {
  const background = useStore((s) => s.snapshot?.settings.background ?? 'gradient')
  const preset = normaliseBackground(background)
  const Bg = BACKGROUND_COMPONENTS[preset]
  if (!Bg) return <SkyGradient />
  return (
    <div className="kokonut-bg" aria-hidden="true">
      <Bg className="h-full w-full" children={null} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppBackground />
    <AuthRoot />
  </StrictMode>
)
