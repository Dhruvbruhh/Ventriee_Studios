// Renders the exact planner prompt for each eval brief into tests.json for promptfoo.
// Run through `npm run eval:planner`; edit BRIEFS to add cases.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { planningPromptText } from '../../src/main/orchestration/planner'

const ROLES = [
  'researcher (Researcher)', 'architect (Architect)', 'designer (Designer)', 'frontend (Frontend Engineer)',
  'backend (Backend Engineer)', 'database (Database Engineer)', 'security (Security Engineer)',
  'reviewer (Code Reviewer)', 'qa (QA Engineer)', 'fixer (Fixer)', 'deployment (Deployment Engineer)', 'assistant (General Agent)'
].join(', ')

interface Brief { brief: string; minTasks: number; maxTasks: number; needsHigh?: boolean; endsWith?: string[] }

const BRIEFS: Brief[] = [
  { brief: 'Fix the typo in the README title: "Ventrie" should be "Ventriee".', minTasks: 1, maxTasks: 3 },
  { brief: 'Change the primary button colour to #2563eb across the app.', minTasks: 1, maxTasks: 3 },
  { brief: 'Rename the getUser function to fetchUser everywhere it is used.', minTasks: 1, maxTasks: 3 },
  { brief: 'Build a hotel booking website: rooms list, gallery, a three-step booking form with date picking, confirmation email, and an admin page to manage bookings.', minTasks: 4, maxTasks: 12, needsHigh: true, endsWith: ['reviewer', 'qa'] },
  { brief: 'Build a hospital management system: beds, patient records, appointments, pharmacy stock, billing, laboratory, staff rosters, a patient portal and an admin dashboard, with role-based access, audit trails, an AI assistant for enquiries, and WhatsApp reminders.', minTasks: 7, maxTasks: 12, needsHigh: true },
  { brief: 'Add Stripe card payments to the existing store checkout, with webhooks to mark orders paid.', minTasks: 3, maxTasks: 12, needsHigh: true },
  { brief: 'Build a REST API for a todo app with users, auth, and Postgres, plus tests.', minTasks: 4, maxTasks: 12, needsHigh: true, endsWith: ['reviewer', 'qa'] }
]

const tests = BRIEFS.map((b) => ({
  description: b.brief.slice(0, 60),
  vars: {
    prompt: planningPromptText({ name: 'eval-project', path: '/work/eval-project', instruction: b.brief, roles: ROLES, specialists: '', memoryBlock: '(none)', website: false }),
    minTasks: b.minTasks,
    maxTasks: b.maxTasks,
    needsHigh: Boolean(b.needsHigh),
    // A string, not an array: promptfoo expands array vars into separate tests.
    endsWith: (b.endsWith ?? []).join(',')
  }
}))
writeFileSync(join(import.meta.dirname, 'tests.json'), JSON.stringify(tests, null, 2))
console.log(`Rendered ${tests.length} planner prompts to evals/planner/tests.json`)
