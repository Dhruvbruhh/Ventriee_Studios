import { execFileSync } from 'node:child_process'

/** Run a Git command in a test workspace with the identity and signing options the suite needs. */
export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
