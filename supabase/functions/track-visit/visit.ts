/** "https://www.Example.com/x" or "example.com" -> "example.com"; '' when it is not a web address. */
export function siteHost(value: string): string {
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`)
    return /^https?:$/.test(url.protocol) ? url.hostname.replace(/^www\./, '') : ''
  } catch {
    return ''
  }
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '')

/** Only the known fields, clipped. Query strings can hold tokens or emails, so they are never stored. */
export function visitRow(body: Record<string, unknown>) {
  return {
    path: text(body.path, 500).split(/[?#]/)[0],
    ref_domain: text(body.ref_domain, 200),
    country: text(body.country, 8),
    device_type: ['desktop', 'mobile', 'tablet'].includes(body.device_type as string) ? body.device_type as string : ''
  }
}
