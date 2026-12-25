import type { Client } from './types'

/** Where the Lead Researcher agent (docs/agent-packs/sales.json) writes its table. */
export const LEADS_FILE = 'docs/sales/leads.md'

export interface Lead {
  name: string
  url: string
  niche: string
  notes: string
}

const cells = (line: string): string[] =>
  line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())

const isDivider = (line: string): boolean => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(line)

/** "[Acme](https://acme.com)" -> "https://acme.com"; bare text stays as written. */
function linkTarget(value: string): string {
  const md = value.match(/\]\((\S+?)\)/)
  if (md) return md[1]
  const bare = value.match(/https?:\/\/\S+/)
  return bare ? bare[0].replace(/[),.]+$/, '') : value
}

const plain = (value: string): string => value.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim()

/** Reads every markdown table in the file; rows need a name column. Other columns go into notes. */
export function parseLeads(markdown: string): Lead[] {
  const lines = markdown.split(/\r?\n/)
  const leads: Lead[] = []
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].includes('|') || !isDivider(lines[i + 1])) continue
    const headers = cells(lines[i]).map((h) => plain(h).toLowerCase())
    const nameCol = headers.findIndex((h) => /^(name|company|business|lead|prospect)/.test(h))
    if (nameCol < 0) continue
    const urlCol = headers.findIndex((h) => /website|url|site|domain/.test(h))
    const nicheCol = headers.findIndex((h) => /niche|industry|sector|category/.test(h))
    let j = i + 2
    for (; j < lines.length && lines[j].includes('|'); j++) {
      const row = cells(lines[j])
      const name = plain(row[nameCol] ?? '')
      if (!name) continue
      const notes = headers
        .map((h, k) => (k === nameCol || k === urlCol || k === nicheCol || !row[k] ? '' : `${cells(lines[i])[k]}: ${row[k]}`))
        .filter(Boolean)
        .join('\n')
      leads.push({
        name,
        url: urlCol >= 0 && row[urlCol] ? linkTarget(row[urlCol]) : '',
        niche: nicheCol >= 0 ? plain(row[nicheCol] ?? '') : '',
        notes
      })
    }
    i = j - 1
  }
  return leads
}

const key = (value: string): string => value.toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '').trim()

/** Leads not on the board yet, matched by website, else by name. Duplicates inside the file count once. */
export function newLeads(leads: Lead[], clients: Pick<Client, 'name' | 'url'>[]): Lead[] {
  const seen = new Set<string>()
  for (const c of clients) {
    if (c.url) seen.add(`u:${key(c.url)}`)
    seen.add(`n:${key(c.name)}`)
  }
  const fresh: Lead[] = []
  for (const lead of leads) {
    const ids = [`n:${key(lead.name)}`, ...(lead.url ? [`u:${key(lead.url)}`] : [])]
    const known = ids.some((id) => seen.has(id))
    ids.forEach((id) => seen.add(id))
    if (!known) fresh.push(lead)
  }
  return fresh
}
