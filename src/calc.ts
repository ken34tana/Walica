import { DEFAULT_TAGS, type Expense, type ExpenseRow, type Group, type Money } from './types'

export const yenOf = (e: Expense) => Math.round(e.amount * e.rate)

export const fixedMoney = (g: Group): Money | null => (g.money?.mode === 'fixed' ? g.money : null)

/**
 * 一括設定モードでは、設定と同じ通貨の支払いを設定のレートで換算し直す。
 * 保存データは書き換えないので、その都度モードに戻せば入力時のレートに戻る。
 */
export function applyMoney(g: Group, rows: ExpenseRow[]) {
  const m = fixedMoney(g)
  return m && m.currency !== 'JPY' ? rows.map((r) => (r.currency === m.currency ? { ...r, rate: m.rate } : r)) : rows
}

/** 一括設定モード(外貨)のときの、円に対する参考額。それ以外は空文字 */
export function approx(g: Group, yen: number) {
  const m = fixedMoney(g)
  if (!m || m.currency === 'JPY') return ''
  const v = yen / m.rate
  return `約 ${v.toLocaleString('ja-JP', { maximumFractionDigits: v < 1000 ? 2 : 0 })} ${m.currency}`
}

/** 円の合計を重みで整数に配分する。端数は支払った人から順に1円ずつ負担する。 */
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
export function totalsByMember(expenses: Expense[]) {
  const t: Record<string, Totals> = {}
  const at = (id: string) => (t[id] ??= { paid: 0, owed: 0, balance: 0 })
  for (const e of expenses) {
    const yen = yenOf(e)
    at(e.payer).balance += yen
    if (e.kind === 'expense') at(e.payer).paid += yen
    for (const [id, v] of Object.entries(allocate(yen, e.split, e.payer))) {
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

export function groupByDate(rows: ExpenseRow[]) {
  const map = new Map<string, ExpenseRow[]>()
  for (const r of rows) map.set(r.date, [...(map.get(r.date) ?? []), r])
  return [...map].map(([date, items]) => ({ date, items, total: sumYen(items) }))
}

/** 支払いの合計(精算の送金は含めない) */
export const sumYen = (rows: Expense[]) =>
  rows.reduce((s, e) => s + (e.kind === 'expense' ? yenOf(e) : 0), 0)

export function tagTotals(rows: Expense[]) {
  const t: Record<string, number> = {}
  for (const e of rows) if (e.kind === 'expense') t[e.tag] = (t[e.tag] ?? 0) + yenOf(e)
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
