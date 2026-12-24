import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildCliInvocation, loadImages, userContent } from '../src/main/engines/engines'
import { attachmentPaths, documentText, recentScreenshots, saveAttachment } from '../src/main/core/attachments'

const png = Buffer.from('89504e470d0a1a0a', 'hex')

describe('attached images', () => {
  it('are saved inside the project and only those are sent', () => {
    const root = mkdtempSync(join(tmpdir(), 'ventriee-att-'))
    const rel = saveAttachment(root, 'shot.png', new Uint8Array(png))
    expect(rel).toMatch(/^\.ventriee\/attachments\/\d+-\w+\.png$/)
    writeFileSync(join(root, 'secret.png'), png)
    expect(attachmentPaths(root, [rel, 'secret.png', '../x.png', '.ventriee/attachments/../../secret.png', 42])).toEqual([join(root, rel)])
    expect(() => saveAttachment(root, 'evil.exe', new Uint8Array(png))).toThrow('PNG')
    expect(() => saveAttachment(root, 'big.png', new Uint8Array(6 * 1024 * 1024))).toThrow('5 MB')
  })

  it('a PDF or text brief becomes text, and an unreadable one says why', async () => {
    const pdf = (content: string) => {
      const objects = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 300]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${content.length}>>stream\n${content}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
      let out = '%PDF-1.4\n'
      const at = objects.map((o, i) => { const pos = out.length; out += `${i + 1} 0 obj${o}endobj\n`; return pos })
      const xref = out.length
      return new TextEncoder().encode(`${out}xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
    }
    expect(await documentText('Brief.PDF', pdf('BT /F1 12 Tf 20 200 Td (Bed Management) Tj 0 -20 Td (Monitor the wards.) Tj ET'))).toBe('Bed Management\nMonitor the wards.')
    await expect(documentText('scan.pdf', pdf(''))).rejects.toThrow('only pictures')
    await expect(documentText('bad.pdf', new TextEncoder().encode('not a pdf'))).rejects.toThrow('could not be read')
    expect(await documentText('a.md', new TextEncoder().encode(' # Shop \n'))).toBe('# Shop')
    expect(await documentText('a.txt', new TextEncoder().encode('x'.repeat(60_001)))).toContain('60001 characters')
    await expect(documentText('a.docx', new Uint8Array(3))).rejects.toThrow('PDF, text or Markdown')
    await expect(documentText('a.txt', new Uint8Array(0))).rejects.toThrow('10 MB')
  })

  it('screenshots agents took are listed newest first, images only', () => {
    const root = mkdtempSync(join(tmpdir(), 'ventriee-shots-'))
    expect(recentScreenshots(root)).toEqual([])
    mkdirSync(join(root, '.ventriee', 'screens'), { recursive: true })
    writeFileSync(join(root, '.ventriee', 'screens', 'a.png'), png)
    writeFileSync(join(root, '.ventriee', 'screens', 'trace.zip'), 'x')
    const shots = recentScreenshots(root)
    expect(shots.map((s) => s.name)).toEqual(['a.png'])
    expect(shots[0].url).toBe(`data:image/png;base64,${png.toString('base64')}`)
  })

  it('go to each API in its own shape, and to CLI agents by path', () => {
    const root = mkdtempSync(join(tmpdir(), 'ventriee-img-'))
    const file = join(root, 'a.png')
    writeFileSync(file, png)
    const input = { prompt: 'Build this', images: [file, join(root, 'missing.png'), join(root, 'notes.txt')] }
    expect(loadImages(input.images)).toHaveLength(1)
    const data = png.toString('base64')
    expect(userContent(input, 'openai')).toEqual([{ type: 'text', text: 'Build this' }, { type: 'image_url', image_url: { url: `data:image/png;base64,${data}` } }])
    expect(userContent(input, 'anthropic')).toEqual([{ type: 'image', source: { type: 'base64', media_type: 'image/png', data } }, { type: 'text', text: 'Build this' }])
    expect(userContent(input, 'gemini')).toEqual([{ text: 'Build this' }, { inline_data: { mime_type: 'image/png', data } }])
    expect(userContent({ prompt: 'plain' }, 'openai')).toBe('plain')
    const codex = buildCliInvocation({ engine: 'cli-codex', model: '', endpoint: '', system: '', prompt: 'x', cwd: root, maxTokens: 1, timeoutMs: 1, images: [file] })
    expect(codex.args).toEqual(expect.arrayContaining(['--image', file]))
  })
})
