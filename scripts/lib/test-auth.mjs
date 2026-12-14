/**
 * A stand-in for Supabase sign-in on this computer, so checks can get past the sign-in screen
 * without a real account and without any bypass in the app. It serves https with a throwaway
 * certificate that only the launched test app trusts (NODE_EXTRA_CA_CERTS), and `buildFor`
 * makes a build that points at it. Run `npm run build` afterwards to get the normal build back.
 */
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { mkdtempSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const account = { email: 'check@example.com', password: randomUUID() }

export async function testAuth(port) {
  const dir = mkdtempSync(join(tmpdir(), 'ventriee-auth-'))
  const key = join(dir, 'key.pem'), cert = join(dir, 'cert.pem')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', key, '-out', cert, '-subj', '/CN=ventriee-test', '-addext', 'subjectAltName=IP:127.0.0.1'],
    { stdio: 'pipe', env: { ...process.env, MSYS_NO_PATHCONV: '1' } })
  const user = { id: randomUUID(), email: account.email, aud: 'authenticated', user_metadata: {}, app_metadata: {} }
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = () => `${part({ alg: 'none' })}.${part({ sub: user.id, session_id: user.id, exp: Math.floor(Date.now() / 1000) + 6 * 3600 })}.x`
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c)).on('end', () => {
      const reply = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
      const path = req.url ?? ''
      if (path.startsWith('/auth/v1/token')) {
        const body = JSON.parse(raw || '{}')
        const ok = path.includes('refresh_token') ? body.refresh_token === 'test-refresh' : body.password === account.password
        return ok ? reply(200, { access_token: token(), refresh_token: 'test-refresh', user }) : reply(400, { error: 'invalid_grant' })
      }
      if (path.startsWith('/auth/v1/user')) return reply(200, user)
      reply(200, []) // cloud tables: an empty account
    })
  })
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve))
  return {
    env: { NODE_EXTRA_CA_CERTS: cert },
    buildFor: () => execFileSync('npm', ['run', 'build'], { stdio: 'pipe', shell: true, env: { ...process.env, VITE_SUPABASE_URL: `https://127.0.0.1:${port}`, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test' } }),
    close: () => server.close()
  }
}
