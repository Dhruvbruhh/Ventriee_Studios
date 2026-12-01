import { expect, test } from 'vitest'
import { docTotal, formatMoney, lineSubtotal, parseMoney } from './billing'

test('line subtotal rounds to cents', () => {
  expect(lineSubtotal({ quantity: 2, unit_price: 10.5 })).toBe(21)
  expect(lineSubtotal({ quantity: 3, unit_price: 0.1 })).toBe(0.3)
  expect(lineSubtotal({ quantity: 0, unit_price: 100 })).toBe(0)
  expect(lineSubtotal({ quantity: -1, unit_price: 10 })).toBe(-10)
})

test('doc total sums lines', () => {
  expect(docTotal([{ quantity: 1, unit_price: 100 }, { quantity: 2, unit_price: 25 }])).toBe(150)
  expect(docTotal([])).toBe(0)
})

test('parseMoney tolerates currency and thousand separators', () => {
  expect(parseMoney('12.50')).toBe(12.5)
  expect(parseMoney('1,250.50')).toBe(1250.5)
  expect(parseMoney('$99')).toBe(99)
  expect(parseMoney('abc')).toBe(0)
})

test('formatMoney is cents-correct', () => {
  expect(formatMoney(1000)).toContain('1,000')
  expect(formatMoney(12.5)).toContain('12.50')
})
