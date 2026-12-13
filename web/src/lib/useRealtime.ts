import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

let nextId = 0

/**
 * Call `reload` when any of `tables` changes, and when the page becomes visible
 * again: phones drop the live connection while the browser is in the background.
 */
export function useRealtime(tables: readonly string[], reload: () => void) {
  const reloadRef = useRef(reload)
  reloadRef.current = reload
  const key = tables.join(',')
  useEffect(() => {
    // Unique name: two pages must never share a channel while one is closing.
    const ch = supabase.channel(`rt-${key}-${nextId++}`)
    for (const table of key.split(',')) {
      ch.on('postgres_changes', { event: '*', schema: 'public', table }, () => reloadRef.current())
    }
    ch.subscribe()
    const onVisible = () => { if (document.visibilityState === 'visible') reloadRef.current() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      void supabase.removeChannel(ch)
    }
  }, [key])
}
