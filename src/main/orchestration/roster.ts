import { MANDATORY_SKILLS, WEBSITE_ROLES } from './roles'
import { reasoningFor } from './team'
import type { TeamMember } from './team'
import { TIER_LIMITS, MAX_TRIES } from './lifecycle'
import { newId } from '../core/store'
import type { Agent, Project, AgentCharter } from '../../shared/types'
import type { OrchestratorDeps } from './orchestrator'

/**
 * The roster/hiring logic of the Orchestrator, moved into its own class so the
 * orchestrator stays focused on running the run. A new project starts with the
 * orchestrator only; everyone else is hired when a task needs them.
 */
export class Roster {
  constructor(
    private deps: OrchestratorDeps,
    private log: (projectId: string, agentId: string | null, taskId: string | null, type: string, message: string) => void,
    private busy: (agent: Agent) => boolean
  ) {}

  ensureRoster(project: Project): Agent[] {
    const existing = this.deps.store.agents(project.id)
    if (existing.length) return existing
    const orchestrator = this.hire(project, 'orchestrator', existing)
    return orchestrator ? [orchestrator] : []
  }

  /** A role's catalogue template (built-in or the owner's own), enabled or not. */
  template(role: string) {
    return this.deps.store.agentCatalogue().templates.find((t) => t.role === role)
  }

  writesCode(role: string, projectId: string): boolean {
    return this.template(role)?.writesCode ?? this.hiredWrites(role, projectId)
  }

  /**
   * Whether a role the plan hired (no catalogue template) writes code. Kept per
   * project in the key-value store, so the answer survives a restart. A role the
   * app knows nothing about is assumed to write code: that is the safe default,
   * because a writer's work is checked for evidence before it counts as done.
   */
  hiredWrites(role: string, projectId: string): boolean {
    const raw = this.deps.store.db.kvGet(`hiredWrites:${projectId}`)
    if (!raw) return true
    try {
      return (JSON.parse(raw) as Record<string, boolean>)[role] !== false
    } catch {
      return true
    }
  }

  rememberHired(projectId: string, member: TeamMember) {
    const raw = this.deps.store.db.kvGet(`hiredWrites:${projectId}`)
    let all: Record<string, boolean> = {}
    try { all = raw ? (JSON.parse(raw) as Record<string, boolean>) : {} } catch { all = {} }
    all[member.role] = member.writesCode
    this.deps.store.db.kvSet(`hiredWrites:${projectId}`, JSON.stringify(all))
  }

  /** Roles the planner may schedule: enabled workers plus any enabled catalogue template the owner has not switched off in this project. */
  plannableRoles(roster: Agent[], website = false): string[] {
    const disabled = new Set(roster.filter((a) => !a.enabled && !a.retiredAt).map((a) => a.role))
    // Someone who already worked here knows the project: a retired agent can be called back.
    const enabled = new Set(roster.filter((a) => a.enabled || a.retiredAt).map((a) => a.role))
    const hireable = this.deps.store.agentCatalogue().templates.filter((t) => t.enabled).map((t) => t.role).filter((role) => (website || !WEBSITE_ROLES.has(role)) && (!disabled.has(role) || enabled.has(role)))
    return [...new Set([...enabled, ...hireable])]
  }

  /** Catalogue roles nobody fills here yet: a plan may write its own version of them for the project. */
  tailorable(roster: Agent[]): string[] {
    return this.deps.store.agentCatalogue().templates.map((t) => t.role).filter((role) => role !== 'assistant' && role !== 'orchestrator' && !roster.some((a) => a.role === role))
  }

  /** Create a worker for a template role, on the engine and model the owner configured in Settings. */
  hire(project: Project, role: string, roster: Agent[]): Agent | null {
    const tpl = this.template(role)
    if (!tpl?.enabled) return null
    const settings = this.deps.store.settings()
    const agent: Agent = {
      id: newId('agt'),
      projectId: project.id,
      role: tpl.role,
      name: tpl.name,
      title: tpl.title,
      engine: tpl.engine || settings.orchestratorEngine,
      model: tpl.engine ? tpl.model : settings.orchestratorModel,
      endpoint: '',
      instructions: tpl.instructions,
      autonomy: tpl.requiresApproval ? 'ask' : 'scoped',
      reasoning: 'auto',
      skills: [...new Set([...tpl.skills, ...MANDATORY_SKILLS])],
      mcpServers: tpl.mcpServers,
      concurrency: 1,
      budgetUsd: tpl.budgetUsd,
      color: tpl.color,
      desk: roster.reduce((max, a) => Math.max(max, a.desk + 1), 0),
      enabled: true,
      status: 'idle',
      currentTaskId: null,
      lastError: null,
      createdAt: Date.now()
    }
    this.deps.store.insertAgent(agent)
    this.deps.memory.bootstrapAgent(agent, project)
    this.log(project.id, agent.id, null, 'plan', `Hired ${agent.name} (${agent.title}) for this run`)
    return agent
  }

  /**
   * The worker for a role: one already here, one who was here before, or a new one made from
   * the Conductor's own description or the catalogue. None when the owner switched the role off.
   */
  agentFor(project: Project, role: string, roster: Agent[], team: TeamMember[], why: Pick<AgentCharter, 'origin' | 'requestedBy'>): Agent | undefined {
    const own = roster.filter((a) => a.role === role)
    const here = own.find((a) => a.enabled)
    if (here) return here
    const gone = own.find((a) => a.retiredAt)
    if (gone) return this.rehire(gone)
    if (own.length) return undefined
    const member = team.find((m) => m.role === role)
    const agent = member ? this.hireMember(project, member, roster, why) : this.hire(project, role, roster)
    if (agent) roster.push(agent)
    return agent ?? undefined
  }

  rehire(agent: Agent): Agent {
    this.deps.store.updateAgent(agent.id, { enabled: true, status: 'idle', lastError: null })
    this.log(agent.projectId, agent.id, null, 'plan', `${agent.name} (${agent.title}) is back, there is new work for them`)
    return Object.assign(agent, { enabled: true, status: 'idle' as const, lastError: null, retiredAt: null })
  }

  /** Let go of agents the Conductor made whose work is done. `all` also ends the reviewer, at the end of a run. */
  retireDone(project: Project, all = false) {
    const open = this.deps.store.tasks(project.id).filter((t) => t.status !== 'done')
    for (const agent of this.deps.store.agents(project.id)) {
      if (!agent.charter || !agent.enabled || this.busy(agent) || agent.status === 'waiting') continue
      if (agent.charter.origin === 'review' ? !all || open.length : open.some((t) => t.agentId === agent.id)) continue
      this.deps.store.updateAgent(agent.id, { enabled: false, status: 'idle', currentTaskId: null, retiredAt: Date.now() })
      this.log(project.id, agent.id, null, 'plan', `${agent.name} (${agent.title}) finished and left the team`)
    }
  }

  /**
   * Make an agent for this job. The owner's catalogue stays untouched: the worker exists in
   * this project only, so a one-off need does not turn into a permanent agent the owner
   * never asked for.
   */
  hireMember(project: Project, member: TeamMember, roster: Agent[], why: Pick<AgentCharter, 'origin' | 'requestedBy'>): Agent | null {
    // A known role made for this project keeps the owner's standards, engine and budget for it.
    const tpl = this.template(member.role)
    if (tpl && !tpl.enabled) return null
    const settings = this.deps.store.settings()
    this.rememberHired(project.id, member)
    const agent: Agent = {
      id: newId('agt'),
      projectId: project.id,
      role: member.role,
      name: member.name,
      title: member.title,
      engine: tpl?.engine || settings.orchestratorEngine,
      // Hybrid routing picks only for agents without a model of their own.
      model: tpl?.engine ? tpl.model : settings.routingMode === 'hybrid' ? '' : settings.orchestratorModel,
      endpoint: '',
      instructions: tpl ? `${member.instructions}\n\nStandards for this role:\n${tpl.instructions}` : member.instructions,
      autonomy: tpl?.requiresApproval ? 'ask' : 'scoped',
      reasoning: reasoningFor(member.tier),
      skills: [...new Set([...member.skills, ...(tpl?.skills ?? [])])],
      mcpServers: tpl?.mcpServers ?? [],
      concurrency: 1,
      budgetUsd: tpl?.budgetUsd ?? TIER_LIMITS[member.tier].budgetUsd,
      color: '#94a3b8',
      desk: roster.reduce((max, a) => Math.max(max, a.desk + 1), 0),
      enabled: true,
      status: 'idle',
      currentTaskId: null,
      lastError: null,
      charter: { ...why, objective: member.objective ?? member.title, writes: this.writesCode(member.role, project.id), maxTries: member.tries ?? MAX_TRIES, maxMinutes: TIER_LIMITS[member.tier].maxMinutes },
      createdAt: Date.now()
    }
    this.deps.store.insertAgent(agent)
    this.deps.memory.bootstrapAgent(agent, project)
    this.log(project.id, agent.id, null, 'plan', `Made ${agent.name} (${agent.title}): ${agent.charter!.objective}`)
    return agent
  }
}
