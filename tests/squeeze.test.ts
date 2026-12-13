import { describe, expect, it } from 'vitest'
import { cleanOutput, squeezeOutput } from '../src/main/orchestration/squeeze'

describe('squeezeOutput', () => {
  it('strips colour codes and progress redraws, collapses repeats', () => {
    const lines = cleanOutput('\x1b[32mok\x1b[0m\nDownloading 1%\rDownloading 50%\rDownloading 100%\nstep 1 done\nstep 2 done\nstep 3 done\n')
    expect(lines[0]).toBe('ok')
    expect(lines[1]).toBe('Downloading 100%')
    expect(lines.join('\n')).toContain('repeated 2 more times')
  })

  it('keeps short output as is', () => {
    expect(squeezeOutput('all good')).toBe('all good')
  })

  it('keeps the errors buried in the middle of long output', () => {
    const noise = Array.from({ length: 400 }, (_, i) => `compiling module_${i}.ts something`)
    const raw = ['> build', ...noise.slice(0, 200), 'src/app.ts(12,5): error TS2322: Type string is not assignable to number.', ...noise.slice(200), 'Done in 4s']
    const out = squeezeOutput(raw.join('\n'), 800)
    expect(out.length).toBeLessThanOrEqual(800)
    expect(out).toContain('error TS2322')
    expect(out).toContain('> build')
    expect(out).toContain('Done in 4s')
    expect(out).toContain('…')
  })
})
