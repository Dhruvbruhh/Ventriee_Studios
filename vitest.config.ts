import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Test fixtures stay in the real system temp (some tests assert "outside a
    // Git repository"), so this sweeps the stale ones each run instead.
    globalSetup: ['tests/globalSetup.ts'],
    // Several suites drive real Git repositories, SQLite files and spawned
    // shells. Under a loaded machine (144 workers, other checkouts building)
    // the default 5s measured the machine, not the code: the heaviest test
    // timed out at 434ms of work. 30s still fails a genuine hang.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Keep the suite scoped to product code. .claude/worktrees holds other
    // sessions' working copies; their tests run in their own contexts.
    exclude: [
      '**/node_modules/**',
      '**/out/**',
      '**/dist/**',
      '**/build/**',
      '**/dist-update-test/**',
      '.claude/**',
      // mobile/ is an Expo app; its __tests__ run under jest, not vitest.
      'mobile/**',
    ],
  },
})
