/** Background presets offered in Settings → Appearance; `image:<src>` is a custom image. */
export interface BackgroundPreset { id: string; label: string }
export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'gradient', label: 'Soft gradient' },
  { id: 'solid', label: 'Solid' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'sunset', label: 'Sunset' },
  { id: 'paths', label: 'Paths' },
  { id: 'caustics', label: 'Caustics' },
  { id: 'drape', label: 'Drape' },
  { id: 'dots', label: 'Dots' },
  { id: 'flow', label: 'Flow' },
  { id: 'halftone', label: 'Halftone' },
  { id: 'ink', label: 'Ink' },
  { id: 'rain-glass', label: 'Rain glass' },
  { id: 'topo', label: 'Topo' }
]

/** Keep only a preset id or a custom image value; anything else resets to the default gradient. */
export function normaliseBackground(value: unknown): string {
  if (typeof value !== 'string') return 'gradient'
  if (BACKGROUND_PRESETS.some((p) => p.id === value)) return value
  if (value.startsWith('image:')) return value
  return 'gradient'
}
