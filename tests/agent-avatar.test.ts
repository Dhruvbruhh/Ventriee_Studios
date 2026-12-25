import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AgentAvatar } from '../src/renderer/src/components/AgentAvatar'

// Static render runs no effects, so this covers the initials fallback (no pack face loaded yet).
const render = (props: Parameters<typeof AgentAvatar>[0]) => renderToStaticMarkup(createElement(AgentAvatar, props))

describe('AgentAvatar', () => {
  const kai = { role: 'frontend', name: 'Kai', color: '#22aa88', status: 'working' as const }

  it('shows initials in the agent colour with a status pip when asked', () => {
    const html = render({ agent: kai, pip: true })
    expect(html).toContain('>KA<')
    expect(html).toContain('--who:#22aa88')
    expect(html).toContain('status-pip working')
    expect(html).toContain('title="Kai"')
  })

  it('leaves the pip out by default and supports the tiny size', () => {
    const html = render({ agent: kai, tiny: true })
    expect(html).toContain('avatar tiny')
    expect(html).not.toContain('status-pip')
  })

  it('falls back to a given name when the agent is gone', () => {
    const html = render({ agent: null, name: 'agt_12' })
    expect(html).toContain('>AG<')
    expect(html).toContain('var(--faint)')
  })
})
