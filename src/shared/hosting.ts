export type HostId = 'vercel' | 'supabase' | 'convex'

export interface HostAccount {
  id: HostId
  connected: boolean
}

/** The vendors whose own CLI login makes a finished prototype run online, in the owner's accounts. */
export const HOSTS: Array<{ id: HostId; name: string; use: string; login: string; hint: string }> = [
  { id: 'vercel', name: 'Vercel', use: 'Puts your prototype online', login: 'npx --yes vercel@latest login', hint: 'It opens your browser to sign in. When the button says Connected, come back here.' },
  { id: 'supabase', name: 'Supabase', use: 'Database, sign-in and file storage', login: 'npx --yes supabase@latest login', hint: 'It gives you a token to paste into the terminal.' },
  { id: 'convex', name: 'Convex', use: 'Realtime database and backend functions', login: 'npx --yes convex@latest login', hint: 'It opens your browser to sign in.' }
]
