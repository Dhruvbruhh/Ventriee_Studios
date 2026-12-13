// Auth + active-workspace context. Holds the signed-in user, the list of
// workspaces (personal + orgs) with the user's role in each, and which one is
// active. The rest of the app reads role from here to gate the UI.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { listWorkspaces, signOut as apiSignOut } from '../lib/api'
import type { Workspace } from '../lib/types'
import { DEMO_ORG_ID, isDemo } from '../lib/demoConfig'
import { pickWorkspace } from '../lib/org'
import { Button } from '../components/ui'

const LAST_WORKSPACE = 'ventriee.workspace'

interface SessionValue {
  user: User
  workspaces: Workspace[]
  workspace: Workspace
  setWorkspaceByOrg: (orgId: string | null) => void
  reloadWorkspaces: () => Promise<void>
  signOut: () => Promise<void>
}

const Ctx = createContext<SessionValue | null>(null)

/** Renders children only when signed in; otherwise calls `onSignedOut`. */
export function SessionProvider({ user, onSignedOut, children }: {
  user: User; onSignedOut: () => void; children: ReactNode
}) {
  const [workspaces, setWorkspaces] = useState<Workspace[] | null>(null)
  const [orgId, setOrgId] = useState<string | null | undefined>(undefined)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const list = await listWorkspaces(user.id)
      setWorkspaces(list)
      // In the demo preview, land on the Ventriee org so the surfaces show data.
      setOrgId((prev) => {
        if (isDemo() && list.some((w) => w.orgId === DEMO_ORG_ID)) return DEMO_ORG_ID
        return pickWorkspace(list, prev, localStorage.getItem(LAST_WORKSPACE))
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load workspaces')
    }
  }, [user.id])

  useEffect(() => { void load() }, [load])

  if (error) {
    return (
      <div className="auth-wrap">
        <div className="state error">
          <h3>Could not load your workspaces</h3>
          <p>{error}</p>
          <div style={{ marginTop: 14 }}><Button onClick={() => void load()}>Try again</Button></div>
        </div>
      </div>
    )
  }
  if (!workspaces) {
    return <div className="auth-wrap"><div className="spinner" /></div>
  }

  const workspace = workspaces.find((w) => w.orgId === orgId) ?? workspaces[0]

  const value: SessionValue = {
    user,
    workspaces,
    workspace,
    setWorkspaceByOrg: (id) => {
      localStorage.setItem(LAST_WORKSPACE, id ?? '')
      setOrgId(id)
    },
    reloadWorkspaces: load,
    signOut: async () => { await apiSignOut(); onSignedOut() },
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useSession(): SessionValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('useSession must be used within SessionProvider')
  return v
}

/** Re-export so components can subscribe to raw auth changes if needed. */
export { supabase }
