/**
 * Shrinks tool output (test runs, builds, logs) before it goes into a model prompt,
 * so the model sees the errors instead of progress bars and the first screen of noise.
 * Deterministic, no model calls. Keeps: the start, every line that looks like a
 * problem (with a little context), and the end, in their original order.
 */

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g
const SIGNAL = /\b(error|errors|failed|failure|fail|exception|traceback|panic|fatal|assert|expected|received|cannot|could not|not found|undefined|denied|refused|timeout|timed out|warning|TS\d{4}|E\d{3,4})\b|✗|×|✘|❌/i
const CONTEXT = 2

/** Strip colour codes and carriage-return progress redraws; collapse repeated lines. */
export function cleanOutput(raw: string): string[] {
  const lines = raw
    .replace(ANSI, '')
    .split('\n')
    .map((line) => (line.includes('\r') ? line.split('\r').filter(Boolean).pop() ?? '' : line).trimEnd())
  const out: string[] = []
  let blank = false
  let prevKey = ''
  let repeats = 0
  const flush = () => { if (repeats > 0) out.push(`  … (same line repeated ${repeats} more time${repeats === 1 ? '' : 's'})`); repeats = 0 }
  for (const line of lines) {
    if (!line.trim()) { if (!blank) { flush(); out.push(''); blank = true }; continue }
    blank = false
    // lines differing only in numbers (progress counters, timings) count as repeats
    const key = line.replace(/\d+(\.\d+)?/g, '#')
    if (key === prevKey) { repeats++; continue }
    flush()
    prevKey = key
    out.push(line)
  }
  flush()
  return out
}

export function squeezeOutput(raw: string, maxChars = 2000): string {
  const lines = cleanOutput(raw)
  const whole = lines.join('\n').trim()
  if (whole.length <= maxChars) return whole

  const keep = new Set<number>()
  const headCount = 3
  for (let i = 0; i < Math.min(headCount, lines.length); i++) keep.add(i)
  for (let i = Math.max(0, lines.length - 8); i < lines.length; i++) keep.add(i)
  lines.forEach((line, i) => {
    if (!SIGNAL.test(line)) return
    for (let j = Math.max(0, i - CONTEXT); j <= Math.min(lines.length - 1, i + CONTEXT); j++) keep.add(j)
  })

  // Build in order, marking gaps; if still too long, prefer later lines (the summary and last errors).
  const picked = [...keep].sort((a, b) => a - b)
  const render = (idx: number[]) => {
    const parts: string[] = []
    idx.forEach((n, k) => {
      if (k > 0 && n !== idx[k - 1] + 1) parts.push('  …')
      parts.push(lines[n])
    })
    return parts.join('\n').trim()
  }
  let text = render(picked)
  while (text.length > maxChars && picked.length > headCount + 1) {
    picked.splice(headCount, 1)
    text = render(picked)
  }
  return text.length > maxChars ? `…${text.slice(-(maxChars - 1))}` : text
}
