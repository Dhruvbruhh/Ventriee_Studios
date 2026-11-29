#!/usr/bin/env node
/**
 * Download the built-in conductor's GGUF model and verify its SHA-256 before
 * writing it to resources/models/conductor.gguf.
 *
 * Used by .github/workflows/release.yml (the packaged app ships this file) and
 * referenced in resources/models/README.md. It fails unless the digest matches,
 * so a tampered or truncated download can never be packaged.
 *
 * Usage:
 *   node scripts/fetch-conductor-model.mjs            # download + verify
 *   node scripts/fetch-conductor-model.mjs --url     # print the source URL
 *   node scripts/fetch-conductor-model.mjs --sha     # print the expected digest
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const EXPECTED_SHA256 = '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db'
const URL = 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf'
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'resources', 'models', 'conductor.gguf')

if (process.argv.includes('--url')) {
  console.log(URL)
  process.exit(0)
}
if (process.argv.includes('--sha')) {
  console.log(EXPECTED_SHA256)
  process.exit(0)
}

console.log(`Downloading conductor model -> ${OUT}`)
const res = await fetch(URL)
if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`)
const buf = Buffer.from(await res.arrayBuffer())

const hash = createHash('sha256').update(buf).digest('hex')
if (hash !== EXPECTED_SHA256) {
  throw new Error(`SHA-256 mismatch\n  got      ${hash}\n  expected ${EXPECTED_SHA256}`)
}

mkdirSync(dirname(OUT), { recursive: true })
writeFileSync(OUT, buf)
console.log(`OK: ${hash} (${buf.length} bytes)`)
