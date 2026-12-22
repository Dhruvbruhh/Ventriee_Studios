import { beforeEach, describe, expect, it, vi } from 'vitest'
const storage = vi.hoisted(() => ({
  isEncryptionAvailable: vi.fn(() => true),
  getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'),
  encryptString: vi.fn((value: string) => Buffer.from(value)),
  decryptString: vi.fn((value: Buffer) => value.toString())
}))
vi.mock('electron', () => ({ safeStorage: storage }))
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/main/core/store'
import { Credentials } from '../src/main/core/credentials'
import { resolveKey } from '../src/main/engines/engines'
import type { Agent } from '../src/shared/types'

beforeEach(() => storage.isEncryptionAvailable.mockReturnValue(true))

describe('manually assigned agent provider key', () => {
  it('stores the provider id on the agent and resolves its own key', () => {
    const s = new Store(join(mkdtempSync(join(tmpdir(), 'vent-prov-')), 'ventriee.db'))
    const p = s.createProject({ name: 'P', path: 'C:/tmp/p', description: '' })
    const agent: Agent = {
      id: 'agt_1', projectId: p.id, role: 'builder', name: 'Builder', title: 'Builder',
      engine: 'api-custom', model: 'model-x', endpoint: 'http://localhost:9999', providerId: 'prv_manual',
      instructions: '', autonomy: 'scoped', reasoning: 'auto', skills: [], mcpServers: [],
      concurrency: 1, budgetUsd: 5, color: '#fff', desk: 0, enabled: true, status: 'idle',
      currentTaskId: null, lastError: null, createdAt: Date.now()
    }
    s.insertAgent(agent)

    // round-trips through the new column
    const stored = s.agents(p.id).find((a) => a.id === agent.id)
    expect(stored?.providerId).toBe('prv_manual')

    // the agent's provider key wins over the shared engine slot
    const creds = new Credentials(s.db)
    creds.setKey('cred:provider:prv_manual', 'manualKey')
    creds.set('api-custom', 'engineKey')
    expect(resolveKey(creds, agent.engine, stored?.providerId)).toBe('manualKey')

    // and updating the assignment keeps the provider id
    s.updateAgent(agent.id, { model: 'model-y' })
    expect(s.agent(agent.id)?.providerId).toBe('prv_manual')
    expect(s.agent(agent.id)?.model).toBe('model-y')
  })
})
