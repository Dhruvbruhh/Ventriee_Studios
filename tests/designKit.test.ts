import { describe, expect, it } from 'vitest'
import { designKitBlock } from '../src/shared/designKit'
import { buildResources } from '../src/shared/resources'

describe('designKitBlock', () => {
  it('gives UI roles the rules, components and licensed asset sources', () => {
    const block = designKitBlock('frontend')
    expect(block).toContain('## Design kit')
    expect(block).toContain('shadcn/ui')
    expect(block).toContain('npm install lucide-react')
    expect(block).toContain('Unsplash')
    expect(block).toContain('ASSETS.md')
    // Non-UI libraries stay out.
    expect(block).not.toContain('Drizzle')
    expect(designKitBlock('designer')).toContain('Fontsource')
  })

  it('is empty for other roles', () => {
    expect(designKitBlock('backend')).toBe('')
    expect(designKitBlock('orchestrator')).toBe('')
  })

  it('shows asset libraries as installed when the project has them', () => {
    const lib = buildResources({ skills: [], plugins: [], mcpServers: [], workflows: [], agents: [], deps: new Set(['@fontsource-variable/inter']) })
    expect(lib.find((r) => r.id === 'library:fontsource')?.state).toBe('installed')
    expect(lib.find((r) => r.id === 'library:lucide')?.state).toBe('missing')
  })
})
