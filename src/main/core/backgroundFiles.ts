import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { extname, join } from 'node:path'
import { RENDERER_ORIGIN } from '../../shared/auth-config'

/** Image extensions a custom background may be. */
const ALLOWED_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']

/** The folder holding the single current custom background copy. */
export function backgroundsDir(userData: string): string {
  return join(userData, 'backgrounds')
}

/** True when the picked file has an allowed image extension. */
export function allowedBackgroundExt(file: string): boolean {
  return ALLOWED_EXT.includes(extname(file).toLowerCase())
}

/** Delete every copied background file so the folder never accumulates. */
export function clearBackgroundFiles(userData: string): void {
  const dir = backgroundsDir(userData)
  // No image was ever picked: nothing to clear (readdirSync would throw ENOENT and fail saveSettings).
  if (!existsSync(dir)) return
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile()) rmSync(join(dir, entry.name), { force: true })
  }
}

/**
 * Copy a picked image into <userData>/backgrounds under a content-hash name and
 * return the small custom-protocol URL that replaces the old multi-MB data URL.
 * Also removes any previous copy so the folder holds only the current image.
 */
export function copyBackgroundFile(userData: string, src: string): string {
  const dir = backgroundsDir(userData)
  mkdirSync(dir, { recursive: true })
  const data = readFileSync(src)
  const hash = createHash('sha1').update(data).digest('hex').slice(0, 16)
  const ext = extname(src).toLowerCase() || '.png'
  const name = `${hash}${ext}`
  const dest = join(dir, name)
  if (!existsSync(dest)) copyFileSync(src, dest)
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name !== name) rmSync(join(dir, entry.name), { force: true })
  }
  return `${RENDERER_ORIGIN}/backgrounds/${name}`
}
