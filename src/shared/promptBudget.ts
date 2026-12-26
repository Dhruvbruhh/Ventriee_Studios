/**
 * Keeps a worker prompt inside what the model can read well (the fresh-context idea
 * from open-gsd/gsd-core). A prompt that fills the window leaves no room for the files
 * the worker opens and makes free models worse, so optional sections go first.
 * The task, acceptance criteria, rules, working method and security never shrink.
 */

/** Dropped whole, in this order, until the prompt fits. */
const DROP = ['Design research', 'Design kit', 'Talking to teammates', 'Teammates', 'Asking for another agent', 'Available skills']
/** Then cut to share what is left, longest first. */
const CUT = ['Context for this task', 'Project documents', 'Prior deliverables', 'What the owner asked for', 'Unread messages addressed to you']

/** Characters a prompt may use: 40% of the window at about 4 characters a token. */
export function promptCharBudget(contextWindowTokens: number): number {
  return Math.max(12_000, Math.round(contextWindowTokens * 4 * 0.4))
}

export function fitPrompt(prompt: string, maxChars: number): { text: string; dropped: string[]; cut: string[] } {
  if (prompt.length <= maxChars) return { text: prompt, dropped: [], cut: [] }
  const parts = prompt.split(/\n(?=## )/)
  const title = (p: string) => (p.startsWith('## ') ? p.slice(3, p.indexOf('\n') === -1 ? undefined : p.indexOf('\n')).trim() : '')
  const size = () => parts.join('\n').length
  const dropped: string[] = []
  for (const name of DROP) {
    if (size() <= maxChars) break
    const i = parts.findIndex((p) => title(p).startsWith(name))
    if (i === -1) continue
    dropped.push(title(parts[i]))
    parts.splice(i, 1)
  }
  const cut: string[] = []
  for (let round = 0; round < CUT.length && size() > maxChars; round++) {
    const idx = parts
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => CUT.some((c) => title(p).startsWith(c)) && p.length > 400)
      .sort((a, b) => b.p.length - a.p.length)[0]
    if (!idx) break
    const over = size() - maxChars
    const keep = Math.max(300, idx.p.length - over - 80)
    parts[idx.i] = `${idx.p.slice(0, keep)}\n… (cut to fit the model's context)\n`
    cut.push(title(idx.p))
  }
  return { text: parts.join('\n'), dropped, cut }
}
