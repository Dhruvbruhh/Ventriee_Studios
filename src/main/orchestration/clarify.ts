import type { Clarification } from '../../shared/types'

const MAX_QUESTIONS = 3

/** Ask the planning model what's missing. A clear brief should get zero questions. */
export function clarifyPrompt(brief: string): string {
  return `Before planning, check this brief for missing requirements that would materially change the result (scope, audience, platform, data, integrations, must-haves).

Brief from the owner: ${brief}

The owner may never have built software before.

Rules:
- Ask only when a wrong guess would change what gets built. Do not ask about details a sensible default covers.
- 0 to ${MAX_QUESTIONS} short questions. If the brief is clear enough to plan, return no questions.
- Ask about their business and what people should be able to do. Never ask about technology, hosting, databases, frameworks or integrations: choose those yourself.
- Plain everyday words a shopkeeper would use, in the language the owner writes in.
- Each question has 2 to 4 short answers to tap (at most six words each) and a default, which is one of them. The default is what most owners of such a business would want in full, never the narrowest answer: someone who taps through still gets a complete result.
- Reply with JSON only.

JSON shape:
{"questions":[{"question":"...","options":["...","..."],"default":"..."}]}`
}

/** Parse the model's questions defensively: fenced, wrapped in prose, or junk. Junk means no questions. */
export function parseClarifyAnswer(raw: string): Clarification[] {
  const candidate = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw)?.[1] ?? raw
  const start = candidate.indexOf('{')
  const end = candidate.lastIndexOf('}')
  if (start === -1 || end <= start) return []
  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as { questions?: unknown }
    if (!Array.isArray(parsed.questions)) return []
    return parsed.questions
      .map((q: { question?: unknown; default?: unknown; answer?: unknown; options?: unknown }) => ({
        question: String(q?.question ?? '').trim().slice(0, 300),
        answer: String(q?.default ?? q?.answer ?? '').trim().slice(0, 300),
        ...(Array.isArray(q?.options) ? { options: [...new Set(q.options.map((o) => String(o ?? '').trim().slice(0, 80)).filter(Boolean))].slice(0, 4) } : {})
      }))
      .filter((q) => q.question)
      .slice(0, MAX_QUESTIONS)
  } catch {
    return []
  }
}

/** Append the owner's answers so the planner sees them as part of the brief. */
export function foldClarifications(brief: string, answers: Clarification[] = []): string {
  const lines = answers.filter((a) => a.question.trim()).map((a) => `- Q: ${a.question.trim()}\n  A: ${a.answer.trim() || '(no preference)'}`)
  return lines.length ? `${brief}\n\nClarifications:\n${lines.join('\n')}` : brief
}
