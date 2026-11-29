import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // Test fixtures stay in the real system temp (some tests assert "outside a
    // Git repository"), so this sweeps the stale ones each run instead.
    globalSetup: ['tests/globalSetup.ts'],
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
