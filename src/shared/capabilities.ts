/**
 * One schema for everything the Conductor can hand to an agent: agents, skills,
 * workflows, hooks, tools, MCP servers, model providers, runtimes and so on.
 * External formats (ECC, Agent Skills) are converted into this by adapters in
 * src/main/capabilities, which keep the original file and its attribution.
 */

export type CapabilityCategory =
  | 'agent' | 'skill' | 'workflow' | 'hook' | 'rule' | 'tool' | 'mcp'
  | 'model-provider' | 'runtime' | 'memory' | 'research' | 'testing' | 'security'

/** How much a capability can do on its own. Only 'prompt-text' is ever given to an agent without review. */
export type SecurityClass = 'prompt-text' | 'skill-files' | 'executable' | 'network'

/** 'quarantined' is recorded but never run: hooks and scripts stay here until a person reviews them. */
export type CapabilityStatus = 'available' | 'installed' | 'quarantined' | 'rejected'

export interface Capability {
  /** `${sourceId}/${category}/${name}`: unique, so the same skill from two sources never collides. */
  id: string
  name: string
  category: CapabilityCategory
  description: string
  source: { id: string; url: string; commit: string; license: string; path: string }
  version: string
  dependencies: string[]
  /** Where it runs as written, e.g. 'any-llm' for plain prompt text, 'claude-code' for a hook. */
  runtimes: string[]
  /** Tools or rights it asks for, as its own file names them (e.g. Read, Bash). */
  permissions: string[]
  resources: { tokens: number }
  modelNeeds: { tier?: 'low' | 'medium' | 'high'; hint?: string }
  io: { input: string; output: string }
  interface: 'prompt' | 'skill-dir' | 'command' | 'hook-command' | 'mcp-server' | 'cli'
  securityClass: SecurityClass
  status: CapabilityStatus
  /** Absolute path of the definition on disk, inside the pinned source checkout. */
  file: string
}

export type SourceStatus = 'integrated' | 'already-have' | 'evaluated' | 'rejected'

export interface SourceRecord {
  id: string
  name: string
  url: string
  /** Pinned commit; adapters fetch exactly this, never a moving branch. */
  commit: string
  version?: string
  license: string
  capabilities: CapabilityCategory[]
  status: SourceStatus
  security: string
  verifiedAt: string
  reason: string
  /** Only for sources an adapter can import: the folders it needs and which adapter reads them. */
  fetch?: { adapter: 'ecc' | 'agent-skills'; paths: string[] }
}

/** Approved sources, checked on 2026-12-14 with the GitHub API (license, last push, HEAD). Not judged by stars. */
export const SOURCES: SourceRecord[] = [
  {
    id: 'ecc', name: 'Everything Claude Code (ECC)', url: 'https://github.com/affaan-m/ECC',
    commit: '4adeee6732a12d1540f49a4d50a38ce8c97f9a53', version: '2.2.3', license: 'MIT',
    capabilities: ['agent', 'skill', 'workflow', 'hook', 'rule'], status: 'integrated',
    security: 'Agents, skills, commands and rules are prompt text and are imported. Hooks run node one-liners that load scripts from the plugin root: recorded as quarantined, never executed. Skills go through the skill scanner before any agent sees them.',
    verifiedAt: '2026-12-14',
    reason: 'Large, maintained set of role prompts and TDD/review/security/research workflows that map onto dynamic agents.',
    fetch: { adapter: 'ecc', paths: ['agents', 'skills', 'commands', 'rules', 'hooks', 'LICENSE', 'VERSION'] }
  },
  {
    id: 'anthropic-skills', name: 'Anthropic Agent Skills', url: 'https://github.com/anthropics/skills',
    commit: 'c82f95bc9d46711013adb11f692bcd915f559ce0', license: 'per-skill (Apache-2.0; docx/pdf/pptx/xlsx are source-available, not open source)',
    capabilities: ['skill'], status: 'integrated',
    security: 'Each skill keeps its own LICENSE.txt. Skills with scripts are marked executable and must pass the skill scanner on install.',
    verifiedAt: '2026-12-14',
    reason: 'Reference implementation of the Agent Skills format Ventriee already uses for its skills folder.',
    fetch: { adapter: 'agent-skills', paths: ['skills', 'README.md', 'THIRD_PARTY_NOTICES.md'] }
  },
  {
    id: 'opencode', name: 'OpenCode', url: 'https://github.com/anomalyco/opencode',
    commit: '5bf2886b259f4acb834bc4fdc72eb4f88ccb3b59', license: 'MIT', capabilities: ['runtime'], status: 'already-have',
    security: 'Runs as the cli-opencode engine in a git worktree; no code is vendored.', verifiedAt: '2026-12-14',
    reason: 'Free models, already wired as an engine; the runtime adapter reports what it can and cannot do.'
  },
  {
    id: 'aider', name: 'Aider', url: 'https://github.com/Aider-AI/aider',
    commit: '5dc9490bb35f9729ef2c95d00a19ccd30c26339c', license: 'Apache-2.0', capabilities: ['runtime', 'workflow'], status: 'evaluated',
    security: 'Not installed. Only the architect/editor idea is used, implemented in Ventriee code.', verifiedAt: '2026-12-14',
    reason: 'Architect/editor split adopted as role models (planning, editing, reviewing). No push since 2026-05, so the CLI itself is not added as an engine.'
  },
  {
    id: 'openhands', name: 'OpenHands', url: 'https://github.com/OpenHands/OpenHands',
    commit: '8a946851ccea2849588f95a184d9d4c26443c763', license: 'MIT', capabilities: ['runtime'], status: 'rejected',
    security: 'Sandbox needs Docker and a long-running server.', verifiedAt: '2026-12-14',
    reason: 'Docker sandbox is heavier than the current per-task git worktrees and not free to run on every PC. Revisit if untrusted code execution is needed.'
  },
  {
    id: 'swe-agent', name: 'SWE-agent', url: 'https://github.com/SWE-agent/SWE-agent',
    commit: '3ea751c087f32b16e039a2233dd6eefecef325d5', license: 'MIT', capabilities: ['runtime'], status: 'rejected',
    security: 'Python + Docker.', verifiedAt: '2026-12-14',
    reason: 'Benchmark-oriented agent loop; overlaps the Conductor and the CLI engines.'
  },
  {
    id: 'swe-rex', name: 'SWE-ReX', url: 'https://github.com/SWE-agent/SWE-ReX',
    commit: '5c995c365dfb1fd5bc56fda688be5d8538f9931f', license: 'MIT', capabilities: ['runtime'], status: 'rejected',
    security: 'Remote shell runtime over Docker/Modal.', verifiedAt: '2026-12-14',
    reason: 'Adds a Python service and Docker for isolation the worktrees already give for trusted code. Not lighter.'
  },
  {
    id: 'freebuff', name: 'Freebuff', url: 'https://github.com/CodebuffAI/freebuff',
    commit: '', license: 'Apache-2.0', capabilities: ['runtime'], status: 'evaluated',
    security: 'Hosted, account-backed agent; client code is open, the service is not.', verifiedAt: '2026-12-14',
    reason: 'Used outside the app for small delegated tasks. No local CLI contract to wrap yet, so no engine adapter.'
  },
  {
    id: 'ollama', name: 'Ollama', url: 'https://github.com/ollama/ollama',
    commit: '6c4c2f529968', license: 'MIT', capabilities: ['model-provider', 'runtime'], status: 'already-have',
    security: 'Local only.', verifiedAt: '2026-12-14', reason: 'Free local models: cli-ollama and api-ollama engines.'
  },
  {
    id: 'graphify', name: 'graphify', url: 'https://github.com/Graphify-Labs/graphify',
    commit: '27692ddcecec', license: 'Apache-2.0', capabilities: ['memory', 'tool'], status: 'already-have',
    security: 'Local Python CLI.', verifiedAt: '2026-12-14', reason: 'Code map for planner and workers (src/main/codegraph.ts).'
  },
  {
    id: 'skillspector', name: 'SkillSpector', url: 'https://github.com/NVIDIA/SkillSpector',
    commit: '87229b3e7317', license: 'Apache-2.0', capabilities: ['security'], status: 'already-have',
    security: 'Optional local CLI.', verifiedAt: '2026-12-14', reason: 'Deep skill scan behind the built-in rules (src/main/skillsec.ts).'
  },
  {
    id: 'promptfoo', name: 'promptfoo', url: 'https://github.com/promptfoo/promptfoo',
    commit: '66ba75deaa4d', license: 'MIT', capabilities: ['testing'], status: 'already-have',
    security: 'Dev dependency only.', verifiedAt: '2026-12-14', reason: 'Planner evals (npm run eval:planner).'
  },
  {
    id: 'mcp-registry', name: 'MCP Registry', url: 'https://github.com/modelcontextprotocol/registry',
    commit: 'c03c27946dcc', license: 'NOASSERTION (repo lists MIT and Apache-2.0 parts)', capabilities: ['mcp'], status: 'already-have',
    security: 'Servers are installed only by the owner and ask for keys per server.', verifiedAt: '2026-12-14',
    reason: 'MCP search and install (src/main/mcpRegistry.ts).'
  },
  {
    id: 'playwright-mcp', name: 'Playwright MCP', url: 'https://github.com/microsoft/playwright-mcp',
    commit: '0b105c561e98', license: 'Apache-2.0', capabilities: ['mcp', 'testing'], status: 'evaluated',
    security: 'Drives a local browser; installable through the MCP registry when a task needs it.', verifiedAt: '2026-12-14',
    reason: 'Ventriee already has its own visual QA and browser steps; offered through the registry instead of bundled.'
  },
  {
    id: 'browser-use', name: 'browser-use', url: 'https://github.com/browser-use/browser-use',
    commit: 'b9e14693e63f', license: 'MIT', capabilities: ['testing', 'tool'], status: 'rejected',
    security: 'Python runtime plus an LLM per step.', verifiedAt: '2026-12-14',
    reason: 'Token-heavy per step; overlaps visual QA and Playwright MCP.'
  },
  {
    id: 'mem0', name: 'mem0', url: 'https://github.com/mem0ai/mem0',
    commit: '50d6f4435b39', license: 'Apache-2.0', capabilities: ['memory'], status: 'rejected',
    security: 'Needs a vector store and an embedding model.', verifiedAt: '2026-12-14',
    reason: 'Ventriee memory (BM25 + project docs + graphify) covers this without a new service.'
  },
  {
    id: 'llmlingua', name: 'LLMLingua', url: 'https://github.com/microsoft/LLMLingua',
    commit: '2c6af3f84b9a', license: 'MIT', capabilities: ['tool'], status: 'rejected',
    security: 'Python + a local model.', verifiedAt: '2026-12-14',
    reason: 'The tool-output squeezer and context budget already compact context without another model.'
  },
  {
    id: 'litellm', name: 'LiteLLM', url: 'https://github.com/BerriAI/litellm',
    commit: 'd143aad4a62c', license: 'NOASSERTION (MIT core, enterprise folder under a commercial license)', capabilities: ['model-provider'], status: 'rejected',
    security: 'Proxy server.', verifiedAt: '2026-12-14',
    reason: 'Routing already lives in src/shared/routing.ts; a proxy adds a service and mixed licensing.'
  },
  {
    id: 'e2b', name: 'E2B', url: 'https://github.com/e2b-dev/E2B',
    commit: '2a6afdcb96a5', license: 'Apache-2.0', capabilities: ['runtime'], status: 'rejected',
    security: 'Cloud sandboxes.', verifiedAt: '2026-12-14', reason: 'Paid hosted service beyond a trial; Ventriee ships free.'
  },
  {
    id: 'roo-code', name: 'Roo Code', url: 'https://github.com/RooCodeInc/Roo-Code',
    commit: 'b867ec914575', license: 'Apache-2.0', capabilities: ['agent'], status: 'rejected',
    security: 'n/a', verifiedAt: '2026-12-14', reason: 'Archived.'
  }
]
