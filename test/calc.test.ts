import { expect, test } from 'vitest'
import { allocate, applyMoney, baseOf, fmtUnits, fromUnits, YEN, yenRef, toUnits, groupByDate, newId, parseAmount, parseGroupId, settle, sortRows, sumUnits, totalsByMember } from '../src/calc'
import type { ExpenseRow, Group } from '../src/types'

const ex = (p: Partial<ExpenseRow>): ExpenseRow => ({
  id: 'x', kind: 'expense', title: 't', payer: 'a', amount: 1000, currency: 'JPY', rate: 1,
  mode: 'equal', split: { a: 1, b: 1 }, tag: 'food', date: '2026-01-01', createdAt: 1, ...p,
})
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)

test('端数は支払った人が負担し、合計は一致する', () => {
  expect(allocate(100, { a: 1, b: 1, c: 1 }, 'b')).toEqual({ a: 33, b: 34, c: 33 })
  expect(allocate(1000, { a: 700, b: 300 })).toEqual({ a: 700, b: 300 })
  for (let t = 1; t < 500; t++) expect(sum(allocate(t, { a: 1.1, b: 2.35, c: 0.7, d: 0 }, 'c'))).toBe(t)
})
test('2人の精算', () => {
  const t = totalsByMember([ex({ amount: 3000 }), ex({ payer: 'b', amount: 1000 })], YEN)
  expect(t.a).toEqual({ paid: 3000, owed: 2000, balance: 1000 })
  expect(settle(t)).toEqual([{ from: 'b', to: 'a', amount: 1000 }])
})
test('送金を記録すると残高が消えるが、支払い合計は変わらない', () => {
  const rows = [ex({ amount: 3000 }), ex({ kind: 'settlement', payer: 'b', amount: 1500, split: { a: 1 } })]
  const t = totalsByMember(rows, YEN)
  expect(settle(t)).toEqual([])
  expect(t.b.paid).toBe(0)
  expect(sumUnits(rows, YEN)).toBe(3000)
})
test('多人数でも精算後の残高は全員0', () => {
  const rows = [ex({ amount: 10001, split: { a: 1, b: 1, c: 1, d: 1 } }), ex({ payer: 'c', amount: 777, split: { b: 1, d: 1 } }), ex({ payer: 'd', amount: 12.5, currency: 'USD', rate: 151.3, split: { a: 1, b: 1, c: 1 } })]
  const t = totalsByMember(rows, YEN)
  const ts = settle(t)
  const b = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.balance]))
  for (const x of ts) { b[x.from] += x.amount; b[x.to] -= x.amount }
  expect(Object.values(b).every((v) => v === 0)).toBe(true)
  expect(ts.length).toBeLessThanOrEqual(3)
})
test('日付ソートと日別集計', () => {
  const rows = [ex({ id: '1', date: '2026-01-02' }), ex({ id: '2', date: '2025-12-31' }), ex({ id: '3', date: '2026-01-02', createdAt: 2 })]
  expect(sortRows(rows, 'desc').map((r) => r.id)).toEqual(['3', '1', '2'])
  expect(groupByDate(sortRows(rows, 'asc'), YEN).map((d) => [d.date, d.total])).toEqual([['2025-12-31', 1000], ['2026-01-02', 2000]])
})
test('入力の解釈', () => {
  expect(parseAmount('1,200')).toBe(1200)
  expect(parseAmount('３５００円')).toBe(3500)
  expect(parseAmount('-5')).toBeNaN()
  expect(parseAmount('')).toBeNaN()
  const id = newId()
  expect(id).toMatch(/^[A-Za-z0-9]{22}$/)
  expect(parseGroupId(`https://x.github.io/Walica/?g=${id}`)).toBe(id)
  expect(parseGroupId(` ${id} `)).toBe(id)
  expect(parseGroupId('https://x.github.io/Walica/')).toBeNull()
})
test('一括設定モードは同じ通貨だけに設定レートを適用し、その都度に戻すと元に戻る', () => {
  const g: Group = { name: 'g', members: {}, tags: {}, createdAt: 1, money: { mode: 'fixed', currency: 'USD', rate: 160 } }
  const rows = [ex({ amount: 10, currency: 'USD', rate: 150 }), ex({ amount: 10, currency: 'EUR', rate: 170 }), ex({ amount: 500 })]
  expect(sumUnits(applyMoney(g, rows), YEN)).toBe(1600 + 1700 + 500)
  const each: Group = { ...g, money: { ...g.money!, mode: 'each' } }
  expect(sumUnits(applyMoney(each, rows), YEN)).toBe(1500 + 1700 + 500)
  expect(baseOf(each)).toEqual(YEN)
})
test('外貨基準の集計は円を経由した端数のずれがなく、精算を記録すると残高が0になる', () => {
  for (const [currency, rate, amount, digits] of [['USD', 151.3, 25.55, 2], ['KRW', 0.11, 12345, 0], ['VND', 0.006, 87001, 0]] as const) {
    const g: Group = { name: 'g', members: {}, tags: {}, createdAt: 1, money: { mode: 'fixed', currency, rate } }
    const b = baseOf(g)
    expect(b.digits).toBe(digits)
    const rows = applyMoney(g, [ex({ amount, currency, rate: 999 }), ex({ amount: 1000, payer: 'b' })])
    expect(fromUnits(sumUnits([rows[0]], b), b)).toBe(amount)
    const [t] = settle(totalsByMember(rows, b))
    const paid = ex({ kind: 'settlement', payer: t.from, amount: fromUnits(t.amount, b), currency, rate, split: { [t.to]: 1 } })
    expect(settle(totalsByMember([...rows, paid], b))).toEqual([])
  }
  const usd = { currency: 'USD', rate: 160, digits: 2 }
  expect(toUnits(1000, 'JPY', 1, usd)).toBe(625)
  expect(fmtUnits(123456, usd)).toBe('$1,234.56')
  expect(yenRef(1000, usd)).toBe('約 ¥1,600')
  expect(yenRef(1000, YEN)).toBe('')
})
