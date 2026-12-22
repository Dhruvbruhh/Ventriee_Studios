import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RichText } from '../src/renderer/src/components/RichText'

const html = (text: string) => renderToStaticMarkup(createElement(RichText, { text }))

describe('chat rich text', () => {
  it('renders bold, inline code, headings and fenced code', () => {
    expect(html('Use **assign** with `bubbfish.zip`')).toBe('Use <strong>assign</strong> with <code class="rt-code">bubbfish.zip</code>')
    expect(html('## Plan\n- one')).toBe('<strong class="rt-h">Plan</strong>\n- one')
    expect(html('Run:\n```bash\nnpm i\n```\nthen go')).toBe('Run:\n<pre class="rt-pre"><code>npm i</code></pre>\nthen go')
  })
  it('never turns model text into HTML', () => {
    expect(html('<img src=x onerror=alert(1)> **<b>x</b>**')).toBe('&lt;img src=x onerror=alert(1)&gt; <strong>&lt;b&gt;x&lt;/b&gt;</strong>')
  })
  it('keeps an unfinished stream readable', () => {
    expect(html('```js\nconst a = 1')).toBe('<pre class="rt-pre"><code>const a = 1</code></pre>')
    expect(html('half **bold')).toBe('half **bold')
  })
  it('renders markdown links', () => {
    expect(html('[Docs](https://example.com)')).toBe('<a href="https://example.com" target="_blank" rel="noreferrer" class="rt-link">Docs</a>')
  })
  it('renders bare URLs without swallowing trailing punctuation', () => {
    expect(html('Go to https://example.com. now')).toBe('Go to <a href="https://example.com" target="_blank" rel="noreferrer" class="rt-link">https://example.com</a>. now')
  })
  it('keeps non-http schemes plain', () => {
    expect(html('[x](javascript:alert(1)) data:y file:z')).toBe('[x](javascript:alert(1)) data:y file:z')
  })
  it('keeps URLs inside inline code plain', () => {
    expect(html('`https://example.com`')).toBe('<code class="rt-code">https://example.com</code>')
  })
  it('renders a table', () => {
    expect(html('| A | B |\n| --- | :-: |\n| 1 | 2 |')).toBe(
      '<div class="rt-table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>')
  })
  it('pads and cuts rows to the header width', () => {
    expect(html('| A | B | C |\n| --- | --- | --- |\n| 1 | 2 |')).toBe(
      '<div class="rt-table"><table><thead><tr><th>A</th><th>B</th><th>C</th></tr></thead><tbody><tr><td>1</td><td>2</td><td></td></tr></tbody></table></div>')
    expect(html('| A | B |\n| --- | --- |\n| 1 | 2 | 3 | 4 |')).toBe(
      '<div class="rt-table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>')
  })
  it('shows an escaped pipe as a plain pipe, and allows two tables in one message', () => {
    expect(html('| A |\n| --- |\n| x \\| y |')).toContain('<td>x | y</td>')
    expect(html('| A |\n| --- |\n| 1 |\n\n| B |\n| --- |\n| 2 |').match(/<table>/g)).toHaveLength(2)
    expect(html('a | b\n|')).toBe('a | b\n|')
  })
  it('keeps a header without a separator plain', () => {
    expect(html('| A | B |\ntext')).toBe('| A | B |\ntext')
  })
})
