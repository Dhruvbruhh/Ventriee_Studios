/**
 * Destructive commands a worker may never run, enforced by each CLI agent's own
 * permission system instead of a line in the prompt (idea from garrytan/gstack's
 * `careful` hook, MIT). Pattern matching is best-effort, not a sandbox: the pre-run
 * checkpoint stays the backstop that can undo a run.
 */

/** Command prefixes; `*` matches the rest. One list feeds every engine. */
export const DENIED_COMMANDS = [
  'rm -rf *', 'rm -fr *', 'rm -r -f *', 'sudo *',
  'git push --force*', 'git push -f*', 'git push origin --force*', 'git push --delete*',
  'git reset --hard*', 'git clean -f*', 'git clean -xf*', 'git checkout -- .*', 'git branch -D *', 'git filter-branch*',
  'Remove-Item * -Recurse*', 'rd /s *', 'rmdir /s *', 'del /s *', 'del /q /s *',
  'format *', 'mkfs*', 'dd if=*', 'shutdown *', 'diskpart*',
  'DROP DATABASE*', 'DROP TABLE*',
  'npm publish*', 'curl * | sh*', 'curl * | bash*', 'iwr * | iex*'
] as const

/** Claude Code `--disallowedTools` entries, for both of its shell tools. */
export function claudeDenyList(): string[] {
  return DENIED_COMMANDS.flatMap((c) => [`Bash(${c})`, `PowerShell(${c})`])
}

/**
 * OpenCode permission rules (its config `permission` form; the last matching rule wins).
 * Checked live with OpenCode 2.1.4: the denied command and any write to the guard file
 * itself are refused, and ordinary writes still pass.
 */
export function openCodePermission(): { bash: Record<string, 'deny'>; edit: Record<string, 'deny'> } {
  const bash: Record<string, 'deny'> = {}
  for (const c of DENIED_COMMANDS) bash[c] = 'deny'
  bash['*.opencode*'] = 'deny'
  return { bash, edit: { '*.opencode*': 'deny' } }
}
