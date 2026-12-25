import { useState } from 'react'
import { allocate, baseOf, fixedMoney, fmtUnits, fmtYen, ordered, parseAmount, tagList, toUnits, today, unitsOf } from './calc'
import { Sheet } from './Sheet'
import { CURRENCIES, type Expense, type ExpenseRow, type Group } from './types'

const PAYER = 'wn:lastPayer'
const str = (n: number) => String(n)

export function ExpenseForm({ g, initial, onSave, onDelete, onAddTag, onClose }: {
  g: Group; initial: ExpenseRow | null; onSave: (e: Expense) => void; onDelete?: () => void
  onAddTag: (name: string) => string; onClose: () => void
}) {
  const members = ordered(g.members)
  const money = fixedMoney(g)
  const base = baseOf(g)
  const settlement = initial?.kind === 'settlement'
  const [payer, setPayer] = useState(() => {
    const last = localStorage.getItem(PAYER) ?? ''
    return initial?.payer ?? (g.members[last] ? last : members[0].id)
  })
  const [title, setTitle] = useState(initial?.title ?? '')
  const [amount, setAmount] = useState(initial ? str(initial.amount) : '')
  const [currency, setCurrency] = useState(initial?.currency ?? money?.currency ?? 'JPY')
  const [rate, setRate] = useState(initial && initial.currency !== 'JPY' ? str(initial.rate) : '')
  const [tag, setTag] = useState(initial?.tag ?? 'food')
  const [date, setDate] = useState(initial?.date ?? today())
  const [mode, setMode] = useState(initial?.mode ?? 'equal')
  const [on, setOn] = useState<string[]>(() =>
    initial ? Object.keys(initial.split).filter((id) => g.members[id]) : members.map((m) => m.id))
  const [parts, setParts] = useState<Record<string, string>>(() =>
    initial?.mode === 'custom' ? Object.fromEntries(Object.entries(initial.split).map(([k, v]) => [k, str(v)])) : {})
  const [error, setError] = useState('')

  const byGroup = currency !== 'JPY' && currency === money?.currency // レートはグループ設定を使う
  // 一括設定モードでは、設定した通貨と円だけを選択肢にする
  const choices = money ? [...new Set([money.currency, 'JPY', initial?.currency ?? money.currency])] : CURRENCIES
  const total = parseAmount(amount)
  const yenRate = currency === 'JPY' ? 1 : byGroup ? money!.rate : parseAmount(rate)
  const yen = Math.round(total * yenRate)
  const units = toUnits(total, currency, yenRate, base)
  const partOf = (id: string) => (parts[id]?.trim() ? parseAmount(parts[id]) : 0)
  // 0.1 + 0.2 のような誤差を避けるため、小数第2位で丸めて比較する
  const rest = Math.round((total - members.reduce((s, m) => s + partOf(m.id), 0)) * 100) / 100
  const equal = units > 0 ? allocate(units, Object.fromEntries(on.map((id) => [id, 1])), payer) : {}

  const submit = () => {
    if (!title.trim()) return setError('何の支払いかを入力してください')
    if (!(total > 0) || total > 1e9) return setError('金額を正しく入力してください')
    if (currency === 'JPY' && !Number.isInteger(total)) return setError('円の金額は整数で入力してください')
    if (!(yenRate > 0)) return setError('為替レートを入力してください')
    if (units < 1) return setError('金額が小さすぎます')
    if (!date) return setError('日付を入力してください')
    if (mode === 'equal' && !on.length) return setError('誰の分かを選んでください')
    if (mode === 'custom' && rest !== 0) return setError('それぞれの金額の合計を、支払い金額と同じにしてください')
    const split = mode === 'equal'
      ? Object.fromEntries(on.map((id) => [id, 1]))
      : Object.fromEntries(members.map((m) => [m.id, partOf(m.id)]).filter(([, v]) => (v as number) > 0))
    localStorage.setItem(PAYER, payer)
    onSave({
      kind: initial?.kind ?? 'expense', title: title.trim(), payer, amount: total, currency, rate: yenRate,
      mode, split, tag, date, createdAt: initial?.createdAt ?? Date.now(),
    })
  }
  const del = onDelete && (
    <button className="text danger" onClick={() => confirm('この記録を削除しますか？') && onDelete()}>この記録を削除</button>
  )

  if (settlement)
    return (
      <Sheet title="精算の記録" onClose={onClose}>
        <p>{g.members[payer]?.name} → {members.filter((m) => on.includes(m.id)).map((m) => m.name).join('、')} {fmtUnits(unitsOf(initial, base), base)}</p>
        <p className="muted">削除すると、この金額が精算前の状態に戻ります。</p>
        {del}
      </Sheet>
    )

  return (
    <Sheet title={initial ? '支払いを編集' : '支払いを追加'} onClose={onClose}>
      <span className="label">誰が払った？</span>
      <div className="chips" role="group" aria-label="誰が払った">
        {members.map((m) => <button key={m.id} aria-pressed={payer === m.id} onClick={() => setPayer(m.id)}>{m.name}</button>)}
      </div>
      <label>何の支払い？
        <input maxLength={100} placeholder="例: 夕食" value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <div className="row amount-row">
        <label className="grow">いくら？
          <input inputMode="decimal" placeholder="0" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>通貨
          <select value={currency} onChange={(e) => { setCurrency(e.target.value); setRate('') }}>
            {choices.map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
      </div>
      {byGroup && <p className="muted">{yen > 0 && `約 ${fmtYen(yen)} `}(1 {currency} = {money!.rate}円・グループ設定のレート)</p>}
      {currency !== base.currency && base.currency !== 'JPY' && units > 0 && <p className="muted">約 {fmtUnits(units, base)}(1 {base.currency} = {base.rate}円・グループ設定のレート)</p>}
      {currency !== 'JPY' && !byGroup && (
        <label>1 {currency} は何円？
          <input inputMode="decimal" placeholder="例: 150" value={rate} onChange={(e) => setRate(e.target.value)} />
          {yen > 0 && <small>約 {fmtYen(yen)}</small>}
        </label>
      )}
      <label>日付<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>

      <span className="label">タグ</span>
      <div className="chips" role="group" aria-label="タグ">
        {tagList(g).map((t) => <button key={t.id} aria-pressed={tag === t.id} onClick={() => setTag(t.id)}>{t.icon} {t.name}</button>)}
        <button onClick={() => {
          const n = prompt('新しいタグの名前')?.trim().slice(0, 20)
          if (!n) return
          setTag(tagList(g).find((t) => t.name === n)?.id ?? onAddTag(n))
        }}>＋ 追加</button>
      </div>

      <span className="label">誰の分？</span>
      <div className="seg" role="group" aria-label="割り方">
        <button aria-pressed={mode === 'equal'} onClick={() => setMode('equal')}>均等に割る</button>
        <button aria-pressed={mode === 'custom'} onClick={() => setMode('custom')}>金額を指定</button>
      </div>
      {members.map((m) => mode === 'equal' ? (
        <label className="check" key={m.id}>
          <input type="checkbox" checked={on.includes(m.id)}
            onChange={(e) => setOn(e.target.checked ? [...on, m.id] : on.filter((x) => x !== m.id))} />
          <span>{m.name}</span>
          {equal[m.id] !== undefined && <span className="muted">{fmtUnits(equal[m.id], base)}</span>}
        </label>
      ) : (
        <label className="check" key={m.id}>
          <span>{m.name}</span>
          <input inputMode="decimal" placeholder="0" value={parts[m.id] ?? ''} onChange={(e) => setParts({ ...parts, [m.id]: e.target.value })} />
        </label>
      ))}
      {mode === 'custom' && total > 0 && rest !== 0 && !Number.isNaN(rest) && (
        <p className="muted">{rest > 0 ? `あと ${rest.toLocaleString()} ${currency}` : `${(-rest).toLocaleString()} ${currency} 多いです`}</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" onClick={submit}>{initial ? '変更を保存' : '追加する'}</button>
      {del}
    </Sheet>
  )
}
