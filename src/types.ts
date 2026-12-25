export interface Member { name: string; order: number }
/** 通貨の扱い。each = 支払いごとに指定、fixed = グループで決めた通貨とレートを一律に使う */
export interface Money { mode: 'each' | 'fixed'; currency: string; rate: number }
export interface Group {
  name: string
  members: Record<string, Member>
  tags: Record<string, Member> // ユーザーが追加したタグ
  createdAt: number
  money?: Money // 未設定は each と同じ
}
export interface Expense {
  kind: 'expense' | 'settlement' // settlement = 精算の送金記録(支払い合計には含めない)
  title: string
  payer: string
  amount: number // currency 建ての金額
  currency: string
  rate: number // 1 currency あたりの円
  mode: 'equal' | 'custom'
  split: Record<string, number> // memberId -> 重み(equal は 1、custom は金額)
  tag: string
  date: string // YYYY-MM-DD
  createdAt: number
}
export type ExpenseRow = Expense & { id: string }

export const DEFAULT_TAGS: { id: string; name: string; icon: string }[] = [
  { id: 'food', name: '食事', icon: '🍽️' },
  { id: 'ticket', name: 'チケット', icon: '🎫' },
  { id: 'transport', name: '交通', icon: '🚃' },
  { id: 'stay', name: '宿泊', icon: '🏨' },
  { id: 'shopping', name: '買い物', icon: '🛍️' },
  { id: 'daily', name: '日用品', icon: '🧻' },
  { id: 'other', name: 'その他', icon: '📌' },
]
export const CURRENCIES = ['JPY', 'USD', 'EUR', 'GBP', 'KRW', 'TWD', 'CNY', 'HKD', 'THB', 'SGD', 'VND', 'AUD']
