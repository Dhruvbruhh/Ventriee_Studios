import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { deployPreview, hostStatus, isPrivateFile, portableLinks, previewUrl, stageProject } from '../src/main/cloud/hosting'

describe('isPrivateFile', () => {
  const cases: Array<[string, boolean]> = [
    ['sub/.ENV', true],
    ['.env.example', false],
    [String.raw`a\.env.local`, true],
    ['config/prod.pem', true],
    ['src/index.ts', false],
    ['node_modules/react/index.js', true],
    ['build/out/app.js', true],
    ['.git/config', true],
    ['id_rsa', true],
    ['id_ed25519.pub', true],
    ['service-account-key.json', true],
    ['x.env.sample', false],
    ['y.env.template', false],
    ['certs/app.p12', true],
    ['data.sqlite', true],
    ['certs/PROD.PEM', true],
    ['graphify-out/graph.html', true],
    ['docs/seo-blueprint.md', true],
    ['docs/plans/research.MD', true],
    ['docs/guide.html', false],
    ['site/docs/readme.md', false]
  ]
  for (const [rel, expected] of cases) {
    it(`${rel} -> ${expected}`, () => {
      expect(isPrivateFile(rel)).toBe(expected)
    })
  }
})

function walk(dir: string, base: string): string[] {
  const acc: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name
    if (e.isDirectory()) acc.push(...walk(join(dir, e.name), rel))
    else acc.push(rel)
  }
  return acc
}

describe('stageProject', () => {
  it('drops .env, node_modules and keys, keeps index.html and src', async () => {
    const src = mkdtempSync(join(tmpdir(), 'ventriee-src-'))
    writeFileSync(join(src, 'index.html'), '<div/>')
    writeFileSync(join(src, '.env'), 'SECRET=1')
    writeFileSync(join(src, 'key.pem'), 'k')
    mkdirSync(join(src, 'node_modules', 'react'), { recursive: true })
    writeFileSync(join(src, 'node_modules', 'react', 'index.js'), 'x')
    mkdirSync(join(src, 'src'))
    writeFileSync(join(src, 'src', 'index.ts'), 'export {}')
    let stage = ''
    try {
      stage = await stageProject(src)
      const files = walk(stage, '')
      expect(files).toContain('index.html')
      expect(files).toContain('src/index.ts')
      expect(files).not.toContain('.env')
      expect(files).not.toContain('key.pem')
      expect(files).not.toContain('node_modules/react/index.js')
    } finally {
      rmSync(src, { recursive: true, force: true })
      if (stage) rmSync(stage, { recursive: true, force: true })
    }
  })
})

describe('portableLinks', () => {
  const files = new Set(['rooms/index.html', 'about.html', 'rooms/garden.html'])
  const has = (p: string) => files.has(p)
  it('points clean links at the file a plain server can find', () => {
    expect(portableLinks('<a href="/rooms">R</a><a class=x href=\'about#team\'>A</a>', 'index.html', has))
      .toBe('<a href="/rooms/">R</a><a class=x href=\'about.html#team\'>A</a>')
    expect(portableLinks('<a href="garden?x=1">G</a><a href="../about">A</a>', 'rooms/index.html', has))
      .toBe('<a href="garden.html?x=1">G</a><a href="../about.html">A</a>')
  })
  it('leaves other links alone', () => {
    const html = '<a href="/">H</a><a href="https://x.com/rooms">X</a><a href="mailto:a@b.c">M</a><a href="#top">T</a><link href="/styles.css"><a href="/missing">?</a><a href="/rooms/">R</a>'
    expect(portableLinks(html, 'index.html', has)).toBe(html)
  })
  it('runs on the staged copy only', async () => {
    const src = mkdtempSync(join(tmpdir(), 'ventriee-links-'))
    mkdirSync(join(src, 'rooms'))
    writeFileSync(join(src, 'rooms', 'index.html'), '<a href="/">home</a>')
    writeFileSync(join(src, 'index.html'), '<a href="/rooms">rooms</a>')
    mkdirSync(join(src, 'docs'))
    writeFileSync(join(src, 'docs', 'seo-blueprint.md'), '# plan')
    let stage = ''
    try {
      stage = await stageProject(src)
      expect(readFileSync(join(stage, 'index.html'), 'utf8')).toBe('<a href="/rooms/">rooms</a>')
      expect(readFileSync(join(src, 'index.html'), 'utf8')).toBe('<a href="/rooms">rooms</a>')
      expect(existsSync(join(stage, 'docs', 'seo-blueprint.md'))).toBe(false)
    } finally {
      rmSync(src, { recursive: true, force: true })
      if (stage) rmSync(stage, { recursive: true, force: true })
    }
  })
})

describe('previewUrl', () => {
  it('returns the first vercel.app url', () => {
    expect(previewUrl('Deploying... https://my-app.vercel.app done')).toBe('https://my-app.vercel.app')
  })
  it('returns null when there is no url', () => {
    expect(previewUrl('no url here')).toBeNull()
  })
})

describe('deployPreview', () => {
  function makeSource() {
    const src = mkdtempSync(join(tmpdir(), 'ventriee-deploy-'))
    writeFileSync(join(src, '.env'), 'X=1')
    writeFileSync(join(src, 'index.html'), '<div/>')
    return src
  }

  it('passes no --prod, stages without .env, and removes the stage on success', async () => {
    const src = makeSource()
    const calls: Array<{ args: string[]; cwd: string }> = []
    let stageHadEnv: boolean | null = null
    try {
      const url = await deployPreview({ name: 'My App', path: src }, async (args, cwd) => {
        calls.push({ args, cwd })
        stageHadEnv = readdirSync(cwd).includes('.env')
        return { ok: true, out: 'Deploying! https://acme.vercel.app' }
      })
      expect(url).toBe('https://acme.vercel.app')
      expect(calls[0].args).not.toContain('--prod')
      expect(calls[0].args).toContain('--project')
      expect(stageHadEnv).toBe(false)
      expect(existsSync(calls[0].cwd)).toBe(false)
    } finally {
      rmSync(src, { recursive: true, force: true })
    }
  })

  it('removes the stage and reports the sign-in message when logged out', async () => {
    const src = makeSource()
    let cwd = ''
    try {
      await expect(deployPreview({ name: 'x', path: src }, async (_args, c) => {
        cwd = c
        return { ok: false, out: '> Logged out.\n> Run `vercel login` to log in.' }
      })).rejects.toThrow('Sign in to Vercel first: Settings, Hosting.')
      expect(existsSync(cwd)).toBe(false)
    } finally {
      rmSync(src, { recursive: true, force: true })
    }
  })

  it('removes the stage when the output has no url', async () => {
    const src = makeSource()
    let cwd = ''
    try {
      await expect(deployPreview({ name: 'x', path: src }, async (_args, c) => {
        cwd = c
        return { ok: true, out: 'no url here' }
      })).rejects.toThrow('Vercel could not deploy')
      expect(existsSync(cwd)).toBe(false)
    } finally {
      rmSync(src, { recursive: true, force: true })
    }
  })

  it('reports a plain message and removes the stage when the CLI is missing (no output)', async () => {
    const src = makeSource()
    let cwd = ''
    try {
      await expect(deployPreview({ name: 'x', path: src }, async (_args, c) => {
        cwd = c
        return { ok: false, out: '' }
      })).rejects.toThrow('Vercel could not deploy: the Vercel CLI (npx) is not available')
      expect(existsSync(cwd)).toBe(false)
    } finally {
      rmSync(src, { recursive: true, force: true })
    }
  })
})

describe('hostStatus', () => {
  it('maps exit codes to connected for each host', async () => {
    const hosts = await hostStatus(async (args) => {
      if (args.includes('vercel@latest')) return { ok: true, out: '' }
      if (args.includes('supabase@latest')) return { ok: false, out: '' }
      return { ok: true, out: '' }
    })
    expect(hosts).toEqual([
      { id: 'vercel', connected: true },
      { id: 'supabase', connected: false },
      { id: 'convex', connected: true }
    ])
  })
})
