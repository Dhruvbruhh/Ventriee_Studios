import { expect, it } from 'vitest'
import { serverUrl } from '../src/main/preview/preview'

it('takes the app address from dev-server output and skips debugger ports', () => {
  expect(serverUrl('Default inspector port 9229 not available, using 9230 instead')).toBeNull()
  expect(serverUrl('Debugger listening on ws://127.0.0.1:9229/abc')).toBeNull()
  expect(serverUrl('  ➜  Local:   http://localhost:5173/')).toBe('http://localhost:5173')
  // The line Vite 6 really prints when it thinks colour is on.
  expect(serverUrl('  \x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m')).toBe('http://localhost:5173')
  expect(serverUrl('Server listening on port 3000')).toBe('http://localhost:3000')
})
