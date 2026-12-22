import { Fragment, type ReactNode } from 'react'

const LINK_RE = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<]+/g

function links(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const m of text.matchAll(LINK_RE)) {
    if (m.index! > last) out.push(<Fragment key={`${key}-l${n++}`}>{text.slice(last, m.index!)}</Fragment>)
    if (m[1] !== undefined) {
      out.push(<a key={`${key}-l${n++}`} href={m[2]} target="_blank" rel="noreferrer" className="rt-link">{m[1]}</a>)
    } else {
      const url = m[0].replace(/[.,);:!?]+$/, '')
      out.push(<a key={`${key}-l${n++}`} href={url} target="_blank" rel="noreferrer" className="rt-link">{url}</a>)
      if (url.length < m[0].length) out.push(<Fragment key={`${key}-l${n++}`}>{m[0].slice(url.length)}</Fragment>)
    }
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(<Fragment key={`${key}-l${n++}`}>{text.slice(last)}</Fragment>)
  return out
}

/** **bold**, `code` and http(s) links inside a line; everything else stays plain text (React escapes it). */
function inline(line: string, key: string): ReactNode[] {
  return line.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).filter(Boolean).reduce<ReactNode[]>((acc, part, i) => {
    const k = `${key}-${i}`
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      acc.push(<strong key={k}>{part.slice(2, -2)}</strong>)
    } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      acc.push(<code key={k} className="rt-code">{part.slice(1, -1)}</code>)
    } else {
      acc.push(...links(part, k))
    }
    return acc
  }, [])
}

function splitCells(row: string): string[] {
  let s = row.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; continue }
    if (s[i] === '|') { cells.push(cur); cur = ''; continue }
    cur += s[i]
  }
  cells.push(cur)
  return cells.map(c => c.trim())
}

function isSeparator(row: string): boolean {
  return row.includes('|') && splitCells(row).every(c => /^:?-+:?$/.test(c))
}

function table(head: string, rows: string[], key: string): ReactNode {
  const headCells = splitCells(head)
  return (
    <div className="rt-table" key={key}>
      <table>
        <thead><tr>{headCells.map((c, i) => <th key={i}>{inline(c, `${key}-h${i}`)}</th>)}</tr></thead>
        <tbody>{rows.map(splitCells).map((cells, ri) => (
          <tr key={ri}>{headCells.map((_, ci) => <td key={ci}>{inline(cells[ci] ?? '', `${key}-r${ri}c${ci}`)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

/**
 * The small Markdown subset models actually send in chat: headings, bold, inline code,
 * fenced code blocks, http(s) links and GitHub-style tables. Lists and paragraphs keep
 * their own line breaks (pre-wrap).
 */
export function RichText({ text }: { text: string }) {
  const blocks = text.split(/(```[^\n]*\n[\s\S]*?(?:```|$))/g)
  return <>{blocks.map((block, b) => {
    if (block.startsWith('```')) {
      const body = block.replace(/^```[^\n]*\n/, '').replace(/```$/, '').replace(/\n$/, '')
      return <pre key={b} className="rt-pre"><code>{body}</code></pre>
    }
    const lines = block.split('\n')
    const nodes: ReactNode[] = []
    for (let l = 0; l < lines.length; l++) {
      const line = lines[l]
      if (line.includes('|') && l + 1 < lines.length && isSeparator(lines[l + 1])) {
        let r = l + 2
        while (r < lines.length && lines[r].includes('|')) r++
        nodes.push(table(line, lines.slice(l + 2, r), `${b}-${l}`))
        l = r - 1
        continue
      }
      const heading = /^#{1,4}\s+(.*)$/.exec(line)
      const end = l < lines.length - 1 ? '\n' : ''
      nodes.push(heading
        ? <Fragment key={`${b}-${l}`}><strong className="rt-h">{inline(heading[1], `${b}-${l}`)}</strong>{end}</Fragment>
        : <Fragment key={`${b}-${l}`}>{inline(line, `${b}-${l}`)}{end}</Fragment>)
    }
    return <Fragment key={b}>{nodes}</Fragment>
  })}</>
}
