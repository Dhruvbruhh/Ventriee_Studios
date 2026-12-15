import { describe, expect, it } from 'vitest'
import { parseRerank, RERANK_MAX, rerankPrompt, rerankShortlist } from '../src/main/capabilities/rerank'

const cands = [
  { id: 'a', description: 'sends email' },
  { id: 'b', description: 'login form help' },
  { id: 'c', description: 'schedules meetings' }
]

describe('parseRerank', () => {
  it('parses a plain JSON array', () => {
    expect(parseRerank('["b","a"]', cands)).toEqual(['b', 'a'])
  })

  it('extracts the array after reasoning text', () => {
    expect(parseRerank('Here you go: ["a"]. Best', cands)).toEqual(['a'])
  })

  it('drops unknown ids', () => {
    expect(parseRerank('["a","zzz","b"]', cands)).toEqual(['a', 'b'])
  })

  it('drops duplicates', () => {
    expect(parseRerank('["b","a","b"]', cands)).toEqual(['b', 'a'])
  })

  it('returns null when there is no array', () => {
    expect(parseRerank('no array here', cands)).toBeNull()
  })

  it('returns [] for an empty array', () => {
    expect(parseRerank('[]', cands)).toEqual([])
  })
})

describe('rerankShortlist', () => {
  it('short-circuits deterministically when ask is null', async () => {
    const res = await rerankShortlist('brief', cands, null)
    expect(res).toEqual({ picked: cands, by: 'deterministic' })
  })

  it('falls back when ask rejects', async () => {
    const res = await rerankShortlist('brief', cands, () => Promise.reject(new Error('boom')))
    expect(res).toEqual({ picked: cands, by: 'deterministic' })
  })

  it('falls back when ask times out', async () => {
    const res = await rerankShortlist('brief', cands, () => new Promise(() => {}), 20)
    expect(res).toEqual({ picked: cands, by: 'deterministic' })
  })

  it('reorders by the model answer', async () => {
    const res = await rerankShortlist('brief', cands, () => Promise.resolve('["b","a"]'))
    expect(res).toEqual({ picked: [cands[1], cands[0]], by: 'model' })
  })

  it('includes each candidate id in the prompt and cuts to RERANK_MAX', async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, description: `desc ${i}` }))
    let prompt = ''
    await rerankShortlist('b', many, async (p) => { prompt = p; return '[]' })
    for (let i = 0; i < RERANK_MAX; i++) expect(prompt).toContain(`c${i}`)
    expect(prompt).not.toContain(`c${RERANK_MAX}`)
  })
})
