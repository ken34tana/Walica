import { DEFAULT_TAGS, type Expense, type ExpenseRow, type Group, type Money } from './types'

export const fixedMoney = (g: Group): Money | null => (g.money?.mode === 'fixed' ? g.money : null)

/**
 * 一括設定モードでは、設定と同じ通貨の支払いを設定のレートで換算し直す。
 * 保存データは書き換えないので、その都度モードに戻せば入力時のレートに戻る。
 */
export function applyMoney(g: Group, rows: ExpenseRow[]) {
  const m = fixedMoney(g)
  return m && m.currency !== 'JPY' ? rows.map((r) => (r.currency === m.currency ? { ...r, rate: m.rate } : r)) : rows
}

/** 集計・表示の基準通貨。金額は最小単位(円なら1円、ドルなら1セント)の整数 = units で計算する */
export interface Base { currency: string; rate: number; digits: number }
export const YEN: Base = { currency: 'JPY', rate: 1, digits: 0 }
export function baseOf(g: Group): Base {
  const m = fixedMoney(g)
  if (!m || m.currency === 'JPY') return YEN
  const digits = new Intl.NumberFormat('ja-JP', { style: 'currency', currency: m.currency }).resolvedOptions().maximumFractionDigits ?? 2
  return { currency: m.currency, rate: m.rate, digits }
}
export function toUnits(amount: number, currency: string, rate: number, b: Base) {
  // 同じ通貨は円を経由せずに計算し、換算の端数でずれないようにする
  const v = currency === b.currency ? amount : (amount * rate) / b.rate
  return Math.round(v * 10 ** b.digits + 1e-7)
}
export const unitsOf = (e: Expense, b: Base) => toUnits(e.amount, e.currency, e.rate, b)
export const fromUnits = (units: number, b: Base) => units / 10 ** b.digits
export function fmtUnits(units: number, b: Base) {
  if (b.currency === 'JPY') return fmtYen(units)
  return new Intl.NumberFormat('ja-JP', { style: 'currency', currency: b.currency }).format(fromUnits(units, b))
}
/** 基準通貨が外貨のときに添える円の参考額。円が基準なら空文字 */
export const yenRef = (units: number, b: Base) =>
  b.currency === 'JPY' ? '' : `約 ${fmtYen(Math.round(fromUnits(units, b) * b.rate))}`

/** 合計(最小単位の整数)を重みで配分する。端数は支払った人から順に1単位ずつ負担する。 */
export function allocate(total: number, weights: Record<string, number>, first?: string) {
  const ids = Object.keys(weights).filter((id) => weights[id] > 0).sort()
  if (first && ids.includes(first)) {
    ids.splice(ids.indexOf(first), 1)
    ids.unshift(first)
  }
  const sum = ids.reduce((s, id) => s + weights[id], 0)
  const out: Record<string, number> = {}
  if (!sum) return out
  let rest = total
  for (const id of ids) {
    out[id] = Math.floor((total * weights[id]) / sum + 1e-7)
    rest -= out[id]
  }
  for (let i = 0; rest > 0; i++, rest--) out[ids[i % ids.length]]++
  return out
}

export interface Totals { paid: number; owed: number; balance: number }

/** paid/owed は支払いのみの集計。balance は精算の送金も反映した残高(+なら受け取る側)。 */
export function totalsByMember(expenses: Expense[], base: Base) {
  const t: Record<string, Totals> = {}
  const at = (id: string) => (t[id] ??= { paid: 0, owed: 0, balance: 0 })
  for (const e of expenses) {
    const total = unitsOf(e, base)
    at(e.payer).balance += total
    if (e.kind === 'expense') at(e.payer).paid += total
    for (const [id, v] of Object.entries(allocate(total, e.split, e.payer))) {
      at(id).balance -= v
      if (e.kind === 'expense') at(id).owed += v
    }
  }
  return t
}

export interface Transfer { from: string; to: string; amount: number }

/** 残高の大きい人同士を順に相殺し、送金回数を少なくする。 */
export function settle(totals: Record<string, Totals>): Transfer[] {
  const list = Object.entries(totals).map(([id, t]) => ({ id, b: t.balance }))
  const out: Transfer[] = []
  for (;;) {
    list.sort((a, b) => b.b - a.b || a.id.localeCompare(b.id))
    const to = list[0]
    const from = list[list.length - 1]
    if (!to || to.b <= 0 || from.b >= 0) return out
    const amount = Math.min(to.b, -from.b)
    out.push({ from: from.id, to: to.id, amount })
    to.b -= amount
    from.b += amount
  }
}

export function sortRows(rows: ExpenseRow[], dir: 'desc' | 'asc') {
  const s = dir === 'desc' ? -1 : 1
  return [...rows].sort((a, b) => s * (a.date.localeCompare(b.date) || a.createdAt - b.createdAt))
}

export function groupByDate(rows: ExpenseRow[], base: Base) {
  const map = new Map<string, ExpenseRow[]>()
  for (const r of rows) map.set(r.date, [...(map.get(r.date) ?? []), r])
  return [...map].map(([date, items]) => ({ date, items, total: sumUnits(items, base) }))
}

/** 支払いの合計(精算の送金は含めない) */
export const sumUnits = (rows: Expense[], base: Base) =>
  rows.reduce((s, e) => s + (e.kind === 'expense' ? unitsOf(e, base) : 0), 0)

export function tagTotals(rows: Expense[], base: Base) {
  const t: Record<string, number> = {}
  for (const e of rows) if (e.kind === 'expense') t[e.tag] = (t[e.tag] ?? 0) + unitsOf(e, base)
  return Object.entries(t).sort((a, b) => b[1] - a[1])
}

export const ordered = (m: Group['members']) =>
  Object.entries(m).map(([id, v]) => ({ id, ...v })).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))

export const tagList = (g: Group) => [
  ...DEFAULT_TAGS,
  ...ordered(g.tags).map((t) => ({ id: t.id, name: t.name, icon: '🏷️' })),
]
export const tagOf = (g: Group, id: string) => tagList(g).find((t) => t.id === id) ?? { id, name: 'その他', icon: '📌' }
export const nameOf = (g: Group, id: string) => g.members[id]?.name ?? '(不明)'

export const fmtYen = (n: number) => `¥${n.toLocaleString('ja-JP')}`
export const fmtAmount = (e: Expense) => `${e.amount.toLocaleString('ja-JP')} ${e.currency}`
export function fmtDate(d: string, withYear = false) {
  const [y, m, day] = d.split('-').map(Number)
  const w = '日月火水木金土'[new Date(y, m - 1, day).getDay()]
  return `${withYear ? `${y}年` : ''}${m}月${day}日(${w})`
}
export function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** 全角数字・カンマ・¥ を許容して数値にする。不正なら NaN。 */
export function parseAmount(s: string) {
  const t = s.normalize('NFKC').replace(/[,\s¥\\円]/g, '')
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN
}

export function newId(len = 22) {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  let out = ''
  while (out.length < len)
    for (const b of crypto.getRandomValues(new Uint8Array(len * 2)))
      if (b < 248 && out.length < len) out += abc[b % 62]
  return out
}
/** 招待リンク(またはIDそのもの)からグループIDを取り出す */
export function parseGroupId(s: string) {
  const m = s.trim().match(/[?&]g=([A-Za-z0-9]{22})(?![A-Za-z0-9])/) ?? s.trim().match(/^([A-Za-z0-9]{22})$/)
  return m?.[1] ?? null
}
