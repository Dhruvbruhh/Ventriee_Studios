/** Accent presets offered in Settings → Appearance; '' is the theme's own accent. */
export const ACCENT_PRESETS: string[] = ['#f07a35', '#6a4bd6', '#2563c9', '#0f766e', '#11815a', '#b0600f', '#c0392b', '#db2777']

/** What people call them: nobody picks a colour by its code. */
export const ACCENT_NAMES = ['Orange', 'Violet', 'Blue', 'Teal', 'Green', 'Amber', 'Red', 'Pink']

/** Keep only a well-formed hex colour; anything else resets to the theme default. */
export function normaliseAccent(value: unknown): string {
  return typeof value === 'string' && /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ? value.toLowerCase() : ''
}

/** Sizes offered in Settings → Appearance and by Ctrl + and Ctrl -. */
export const UI_SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.5]

/** The offered size nearest to any value; anything unreadable is normal size. */
export function normaliseScale(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? UI_SCALES.reduce((best, s) => (Math.abs(s - n) < Math.abs(best - n) ? s : best)) : 1
}

/** One step bigger or smaller, stopping at the ends. */
export function stepScale(value: unknown, step: 1 | -1): number {
  return UI_SCALES[Math.min(UI_SCALES.length - 1, Math.max(0, UI_SCALES.indexOf(normaliseScale(value)) + step))]
}
