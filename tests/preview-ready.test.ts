import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../src/main/core/store'
import { MemoryService } from '../src/main/knowledge/memory'
import { Credentials } from '../src/main/core/credentials'
import { Orchestrator } from '../src/main/orchestration/orchestrator'
import type { Project } from '../src/shared/types'

describe('previewReady', () => {
  it('waits for a starting preview to become ready before returning its URL', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'ventriee-pr-'))
    const workspace = mkdtempSync(join(tmpdir(), 'ventriee-prw-'))
    const store = new Store(join(userData, 'ventriee.db'))
    const project = store.createProject({ name: 'p', path: workspace, description: '' })

    let url: string | null = null
    const previewReady = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20))
      url = 'http://127.0.0.1:9999'
      return url
    })

    const orchestrator = new Orchestrator({
      store,
      memory: new MemoryService(store, userData),
      creds: new Credentials(store.db),
      emit: new EventEmitter(),
      notify: () => {},
      models: () => [],
      providerConfigs: () => [],
      previewUrl: () => url,
      previewReady
    })

    const result = await (orchestrator as unknown as {
      rendered: (p: Project) => Promise<string | null>
    }).rendered(project)

    expect(previewReady).toHaveBeenCalledWith(project.id, 45_000)
    expect(result).toBe('http://127.0.0.1:9999')
  })
})
