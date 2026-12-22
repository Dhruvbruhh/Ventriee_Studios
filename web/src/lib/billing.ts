// Pure money math for proposals/invoices line items. No currency symbols here;
// formatMoney is for display only, so totals stay plain numbers for tests.
import type { LineItem } from './types'

/** One line's subtotal, rounded to cents. Accepts strings from <input>. */
export function lineSubtotal(item: Pick<LineItem, 'quantity' | 'unit_price'>): number {
  const q = Number(item.quantity) || 0
  const p = Number(item.unit_price) || 0
  return Math.round(q * p * 100) / 100
}

/** Sum of a document's line items. */
export function docTotal(items: Pick<LineItem, 'quantity' | 'unit_price'>[]): number {
  return Math.round(items.reduce((sum, i) => sum + lineSubtotal(i), 0) * 100) / 100
}

/** Parse a user-typed string like "1,250.50" into a number (cents-rounded). */
export function parseMoney(raw: string): number {
  const n = Number(String(raw).replace(/[^0-9.\-]/g, ''))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

const MONEY = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })

export function formatMoney(value: number | string): string {
  return MONEY.format(Number(value) || 0)
}
