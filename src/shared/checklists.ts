import { LOGIN_CHECKS } from './security'
import { wantedText } from './trustedSkills'

/**
 * Short checklists for the agent that builds a thing, so it is right the first time instead of
 * found by a later review. From the owner's resource library. Only the ones a task calls for are
 * sent: each is text the agent pays for.
 */
const LISTS: Array<{ name: string; needs: RegExp; text: string }> = [
  {
    name: 'Login',
    needs: /\b(log ?ins?|log(s|ged|ging)? in|sign[- ]?(in|up)|passwords?|authentication|auth|otp|sessions?|user accounts?|roles? and permissions?)\b/i,
    text: LOGIN_CHECKS
  },
  {
    name: 'Forms and server routes',
    needs: /\b(forms?|api|endpoints?|route handlers?|server actions?|webhooks?|uploads?|backend)\b/i,
    text: 'check every input on the server too (type, length, unknown fields refused); limit how often one visitor may call it, and never trust a client-sent address header for that; a user reads and changes only their own data; keys stay in server environment variables; show loading, success and failure, and keep what was typed when it fails.'
  },
  {
    name: 'Public pages',
    needs: /\b(home ?page|landing|public (site|website|pages?)|web ?site|seo|metadata|site (shell|layout|foundation))\b/i,
    text: 'one h1, a real title and description per page; share image and Open Graph tags; favicon; a custom 404; sitemap.xml and robots.txt; alt text; compressed images; the main action visible without scrolling, also on phones; no filler text, no made-up reviews, numbers or logos.'
  },
  {
    name: 'Personal data',
    needs: /\b(gdpr|personal data|patients?|medical|health records?|students?|newsletters?|cookies?|analytics|tracking|consent)\b/i,
    text: 'collect only what is needed; no tracker before consent, and refusing is as easy as accepting; no pre-ticked boxes; people can get and delete their data; real personal data never in logs, tests or sample data.'
  },
  {
    name: 'AI features',
    needs: /\b(chatbots?|ai (assistant|features?|chat|answers?|agent)|llm|rag|openai|gemini|anthropic)\b/i,
    text: 'call the model only from the server; limit use per user and set a spending cap; treat what users and documents say as data, not instructions; the model never decides what a user may see; say plainly when it fails or does not know.'
  }
]

/** The checklists a task calls for, as one prompt section; '' when none does. */
export function checklistBlock(task: string): string {
  const wanted = wantedText(task)
  const hits = LISTS.filter((l) => l.needs.test(wanted))
  return hits.length ? `## Get these right while you build (only where they apply to this task)\n${hits.map((l) => `- ${l.name}: ${l.text}`).join('\n')}\n\n` : ''
}
