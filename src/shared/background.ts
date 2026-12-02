/** Background presets offered in Settings → Appearance; `image:<src>` is a custom image. */
export interface BackgroundPreset { id: string; label: string }
export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  { id: 'gradient', label: 'Soft gradient' },
  { id: 'solid', label: 'Solid' },
  { id: 'ocean', label: 'Ocean' },
  { id: 'sunset', label: 'Sunset' }
]

/** Keep only a preset id or a custom image value; anything else resets to the default gradient. */
export function normaliseBackground(value: unknown): string {
  if (typeof value !== 'string') return 'gradient'
  if (BACKGROUND_PRESETS.some((p) => p.id === value)) return value
  if (value.startsWith('image:')) return value
  return 'gradient'
}
