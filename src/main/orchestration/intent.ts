/** What the owner's message is asking for, decided by the chat model with a heuristic fallback. */
export type ChatIntent = 'prototype' | 'feature' | 'fix' | 'question'

/**
 * Per-intent protocol appended to the planning chat system prompt.
 * - prototype/feature: 3-5 focused questions in ONE message when the idea is
 *   vague, then a meta-plan card the owner can approve.
 * - fix: reproduction and acceptance first; never redesign.
 * - question: just answer; no interrogation, no plan card.
 */
export function protocolFor(intent: ChatIntent, autopilot = false): string {
  // Autopilot asks its own questions as buttons and then builds, so the reply must not ask a second set or point at a button.
  if (autopilot && intent !== 'question') return `The studio starts planning and building from this message by itself. Next it may show the owner a few questions with answers to tap.
- Reply in two or three short sentences: say in plain words what you understood they want, and that you are starting.
- Ask no questions, list no steps, and do not mention any button.
- The owner may never have built software before: no technical words. Write in the language they write in.`
  switch (intent) {
    case 'prototype':
      return `The owner wants something NEW (a prototype or product). Work in two steps:
1. If important decisions are still open, ask 3-5 focused questions — in one single message, numbered, each with a proposed default so the owner can just say "ok".
2. Once the idea is concrete enough, reply with a "Here's what I'll do" card before anything else:

**Here's what I'll do**
- **Goal:** one sentence.
- **Scope:** what this build includes (short list).
- **Out of scope:** what you will deliberately not build.
- **Done means:** how the owner will check it works.

Do not start step 2 in the same message as step 1.`
    case 'feature':
      return `The owner wants to ADD to something existing. Work in two steps:
1. If placement, data or behavior are still open, ask 3-5 focused questions — in one single message, numbered, each with a proposed default so the owner can just say "ok".
2. Once concrete, reply with a "Here's what I'll do" card before anything else:

**Here's what I'll do**
- **Goal:** one sentence.
- **Scope:** what changes (short list).
- **Out of scope:** what you will deliberately not touch.
- **Done means:** how the owner will check it works.

Do not start step 2 in the same message as step 1.`
    case 'fix':
      return `The owner is reporting something BROKEN. Do not redesign. First pin down, in one short message: what exactly happens, what should happen instead, and how to reproduce it (ask for missing pieces with proposed defaults). Then reply with a "Here's what I'll do" card: Goal, Scope (the smallest change that fixes it), Out of scope, Done means (the reproduction now passes).`
    case 'question':
      return `The owner is ASKING something, not commissioning work. Answer directly and concretely. Do not interrogate, do not produce a plan card. If answering well needs one missing fact, ask for it in the same message as your best-effort answer.`
  }
}

/** Parse a one-word model reply into an intent; anything else is a feature ask. */
export function parseIntent(reply: string): ChatIntent {
  const m = reply.toLowerCase()
  if (/\bprototype\b/.test(m)) return 'prototype'
  if (/\bfix\b|\bbug\b/.test(m)) return 'fix'
  if (/\bquestion\b/.test(m)) return 'question'
  return 'feature'
}

const THING = String.raw`(?:web\s?-?(?:sit|ste)\w*|web\s?(?:page|app)s?|(?:land\w*\s)?pages?|sites?|apps?|applications?|software|systems?|stores?|shops?|portals?|games?|bots?|chatbots?|dashboards?|platforms?|tools?)`
/** Words that show a sentence is about something that already exists, or about learning, not an order for something new. */
const NOT_NEW = String.raw`(?:the|this|that|it|my|our|your|help|know|understand|learn|fix\w*)\b`
const ORDERS = [
  // "can u make website for my shop", "i need a app for my gym"
  new RegExp(String.raw`\b(?:buil?d|make?|creat\w*|crate|design|develop|want|need)\b(?:\s+(?!${NOT_NEW})[\w'-]+){0,5}?\s+${THING}\b`, 'i'),
  // "website for my gym", "online store where people order cakes"
  new RegExp(String.raw`^\W*(?!${NOT_NEW})(?:[\w'-]+\s+){0,3}?${THING}\s+(?:for|where|with|ke\s+li\w+)\s`, 'i'),
  // Hinglish: "mera gym ka website banao", "mujhe app chahiye"
  new RegExp(String.raw`\b${THING}\b.{0,60}\b(?:bana|banao|banado|banaao|banwa\w*|banana|chah?iy?e|chaiye|chaahiye)\b`, 'i'),
  /\b(?:bana\s?o|bana\s?do|banwa\s?do)\b/i,
  /(?:वेबसाइट|साइट|ऐप|एप).*(?:बना|चाहिए)/
]
const ASKING = /^\W*(?:how (?:much|long|does|do you|is|are)|what|why|when|which|who|where|does|is|are)\b|\b(?:kaise|kyu|kyun|kyon|kitn[aei])\b/i

/** Whether this is someone ordering something new, however roughly they typed it. */
export const ordersNew = (text: string) => !ASKING.test(text) && ORDERS.some((re) => re.test(text))

/** Cheap local fallback when the model call fails or the setting is off. */
export function guessIntent(text: string): ChatIntent {
  // Commissioning beats asking: "Can you build me an app?" is a prototype ask, and so is an app about broken street lights.
  if (ordersNew(text)) return 'prototype'
  if (/\b(broken|fail\w*|error\w*|crash\w*|bug|wrong|doesn'?t work|not working|fix(?:ed|ing)?|kharab|nahi chal\w*|kaam nahi)\b/i.test(text)) return 'fix'
  if (/\b(new app|prototype|mvp|from scratch)\b/i.test(text) || /\b(build|create|make)\s+(me\s+|us\s+)?(a|an|the|my|our|new)\b/i.test(text)) return 'prototype'
  if (/^\s*(how|what|why|when|which|can you explain|is it possible|does )/i.test(text.trim()) || text.trim().endsWith('?')) return 'question'
  // Talk about the reply itself, greetings and thanks are chat, not a build order.
  if (/^\s*(reply|respond|say|tell me|answer|thanks|thank you|hi|hello|hey)\b/i.test(text)) return 'question'
  return 'feature'
}

const INTENT_SYSTEM = `Classify the owner's last message. Reply with exactly one word, nothing else:
- "prototype" — they describe something new to build from scratch
- "feature" — they want to add or change part of an existing product
- "fix" — they report something broken or wrong
- "question" — they are asking or chatting, not commissioning (greetings, thanks, "reply with X", "say Y")`

/** One cheap model call; falls back to the local heuristic on any failure. */
export async function classifyIntent(
  run: (input: { system: string; prompt: string; maxTokens: number }) => Promise<string | null>,
  text: string
): Promise<ChatIntent> {
  try {
    const reply = await run({ system: INTENT_SYSTEM, prompt: text.slice(0, 4000), maxTokens: 8 })
    return reply ? parseIntent(reply) : guessIntent(text)
  } catch {
    return guessIntent(text)
  }
}

