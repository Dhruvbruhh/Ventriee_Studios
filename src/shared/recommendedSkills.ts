export interface RecommendedSkill {
  ref: string
  owner: string
  repo: string
  skill: string
  why: string
  roles: string[]
}

/** Short curated list offered in the Skills panel; installed via the vetted installer. */
export const RECOMMENDED_SKILLS: RecommendedSkill[] = [
  {
    ref: 'DietrichGebert/ponytail@ponytail',
    owner: 'DietrichGebert',
    repo: 'ponytail',
    skill: 'ponytail',
    why: 'Smallest complete change and plain replies. Every agent is set to use it (MANDATORY_SKILLS).',
    roles: ['all']
  },
  {
    ref: 'anthropics/skills@frontend-design',
    owner: 'anthropics',
    repo: 'skills',
    skill: 'frontend-design',
    why: 'Distinctive, non-generic interface design for frontend and designer agents.',
    roles: ['frontend', 'designer']
  },
  {
    ref: 'vercel-labs/agent-skills@vercel-react-best-practices',
    owner: 'vercel-labs',
    repo: 'agent-skills',
    skill: 'vercel-react-best-practices',
    why: 'React and Next.js performance and correctness rules from Vercel.',
    roles: ['frontend']
  }
]
