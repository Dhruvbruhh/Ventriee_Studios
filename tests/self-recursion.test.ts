import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// A rewrite once left `function projectFor(id) { const project = projectFor(id) … }`, which broke every
// project handler at runtime while typecheck and tests stayed green. Flag any function whose first statement calls itself.
const FIRST_CALL_SELF = /function\s+(\w+)\s*(?:<[^>]*>)?\([^)]*\)[^{]*\{\s*(?:(?:const|let)\s+\w+\s*=\s*|return\s+)?(?:await\s+)?\1\(/g
const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [])

describe('no function starts by calling itself', () => {
  it('catches the projectFor mistake', () => {
    expect('function projectFor(id: string): Project {\n  const project = projectFor(id)\n  return project\n}'.match(FIRST_CALL_SELF)).not.toBeNull()
  })
  it('src is clean', () => {
    const hits = files('src').flatMap((f) => [...readFileSync(f, 'utf8').matchAll(FIRST_CALL_SELF)].map((m) => `${f}: ${m[1]}`))
    expect(hits).toEqual([])
  })
})
