# Database and ERD

There are two databases. The local one is the source of truth for builds.

## Local: SQLite (`src/main/core/db.ts`)

```mermaid
erDiagram
  projects ||--o{ agents : has
  projects ||--o{ tasks : has
  projects ||--o{ jobs : "runs as"
  projects ||--o{ conversations : has
  conversations ||--o{ chat_messages : holds
  conversations ||--o{ prompts : produces
  agents ||--o{ tasks : works
  tasks ||--o{ sessions : "tried in"
  tasks ||--o{ model_outcomes : scores
  workflows ||--o{ workflow_versions : keeps
  memories ||--o{ memory_versions : keeps
```

| Tables | What they hold |
|---|---|
| projects, clients | Projects and who they are for |
| agents, skills | The team and what it knows |
| tasks, jobs, sessions, events | The plan, each run, each try, and the log |
| conversations, chat_messages, prompts, assignments, chat_templates | Chat and briefs |
| messages | Mail between agents, and notes to the owner |
| memories, memory_versions | What is remembered, with history |
| model_outcomes | How each model did, used to choose the next one |
| workflows, workflow_versions, automations | Repeated work |
| providers, mcp_tool_calls, kv, cloud_sync | Providers, tool use, small values, sync state |

Relations are kept by the app's code. `tasks.dependsOn` is a JSON list of task ids. `MIGRATIONS` is append-only: never
change an entry that has shipped, add a new one.

## Cloud: Supabase Postgres (`supabase/migrations/`)

| Tables | What they hold |
|---|---|
| organizations, memberships, profiles | Who belongs where |
| projects, tasks, task_assignments, task_comments, shared_resources | Shared work |
| devices, device_grants, commands, push_tokens | Remote control |
| companies, contacts, deals, activities, leads | Clients |
| proposals, proposal_items, invoices, invoice_items | Billing |
| site_events, uptime_checks | Site visits and uptime |
| audit_log | A record that cannot be edited through the API |

Every table has row-level security. More: [DATABASE_ARCHITECTURE.md](DATABASE_ARCHITECTURE.md)
