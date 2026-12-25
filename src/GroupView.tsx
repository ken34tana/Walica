import { useEffect, useRef, useState } from 'react'
import { TrialNote } from './App'
import {
  applyMoney, baseOf, fmtAmount, fmtDate, fmtUnits, fmtYen, fromUnits, groupByDate, nameOf, newId, ordered, parseAmount, settle, sortRows, sumUnits, tagList, tagOf,
  tagTotals, today, totalsByMember, unitsOf, yenRef, type Base,
} from './calc'
import { ExpenseForm } from './ExpenseForm'
import { deliver, makePdf } from './pdf'
import { Sheet } from './Sheet'
import type { Snapshot, Store } from './store'
import { CURRENCIES, type Expense, type ExpenseRow, type Group } from './types'

type Tab = 'history' | 'summary' | 'settle'
type SheetState = null | 'settings' | 'pdf' | 'share' | { edit: ExpenseRow | null }

export function GroupView({ store, gid, onHome, onLoaded }: {
  store: Store; gid: string; onHome: () => void; onLoaded: (name: string) => void
}) {
  const [group, setGroup] = useState<Snapshot<Group | null>>()
  const [exp, setExp] = useState<Snapshot<ExpenseRow[]>>()
  const [error, setError] = useState('')
  const [tab, setTab] = useState<Tab>('history')
  const [sheet, setSheet] = useState<SheetState>(null)
  const loaded = useRef(onLoaded)
  loaded.current = onLoaded

  useEffect(() => {
    const fail = (e: Error) => setError(`データを読み込めませんでした: ${e.message}`)
    const a = store.watchGroup(gid, setGroup, fail)
    const b = store.watchExpenses(gid, setExp, fail)
    return () => { a(); b() }
  }, [store, gid])
  const name = group?.data?.name
  useEffect(() => { if (name) { loaded.current(name); document.title = name } }, [name])

  const g = group?.data
  if (!g || !exp) {
    const missing = group && !g && !group.offline
    return (
      <main className="home">
        <p className={error || missing ? 'error' : 'lead'}>
          {error || (missing ? 'グループが見つかりません。リンクを確認してください。' : '読み込み中… (初回は通信が必要です)')}
        </p>
        <button className="secondary" onClick={onHome}>ホームへ</button>
      </main>
    )
  }

  const rows = applyMoney(g, exp.data)
  const run = (p: Promise<void>) => void p.catch((e) => alert(`保存できませんでした: ${
    e.code === 'permission-denied' ? 'データベースに拒否されました。Firebaseのルールが最新か確認してください。' : e.message}`))
  const save = (id: string | null, e: Expense) => { run(store.putExpense(gid, id ?? newId(), e)); setSheet(null) }
  const status = !store.shared ? '' : group.pending || exp.pending ? '未送信あり' : exp.offline ? 'オフライン' : '同期済み'

  return (
    <>
      <header>
        <button className="icon" aria-label="ホームへ" onClick={onHome}>‹</button>
        <div className="title">
          <h1>{g.name}</h1>
          {status && <small data-status={status}>{status}</small>}
        </div>
        <button className="head-btn" onClick={() => setSheet('share')}>招待</button>
        <button className="head-btn" onClick={() => setSheet('settings')}>設定</button>
      </header>
      <main>
        {!store.shared && <TrialNote />}
        {error && <p className="error" role="alert">{error}</p>}
        {tab === 'history' && <History g={g} rows={rows} onEdit={(e) => setSheet({ edit: e })} onPdf={() => setSheet('pdf')} />}
        {tab === 'summary' && <Summary g={g} rows={rows} />}
        {tab === 'settle' && <Settle g={g} rows={rows} onEdit={(e) => setSheet({ edit: e })} onRecord={(e) => save(null, e)} />}
      </main>
      <button className="fab" onClick={() => setSheet({ edit: null })}>＋ 支払いを追加</button>
      <nav>
        {([['history', '履歴'], ['summary', '集計'], ['settle', '精算']] as const).map(([k, l]) => (
          <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => { setTab(k); scrollTo(0, 0) }}>{l}</button>
        ))}
      </nav>

      {sheet === 'share' && <Share g={g} shared={store.shared} onClose={() => setSheet(null)} />}
      {sheet === 'pdf' && <PdfSheet g={g} rows={rows} onClose={() => setSheet(null)} />}
      {sheet === 'settings' && (
        <Settings g={g} rows={rows} patch={(p) => run(store.patchGroup(gid, p))} onClose={() => setSheet(null)} />
      )}
      {sheet && typeof sheet === 'object' && (
        <ExpenseForm g={g} initial={sheet.edit} onClose={() => setSheet(null)}
          onSave={(e) => save(sheet.edit?.id ?? null, e)}
          onAddTag={(label) => {
            const id = newId(8)
            run(store.patchGroup(gid, { [`tags.${id}`]: { name: label, order: Date.now() } }))
            return id
          }}
          onDelete={sheet.edit ? () => { run(store.removeExpense(gid, sheet.edit!.id)); setSheet(null) } : undefined} />
      )}
    </>
  )
}

function History({ g, rows, onEdit, onPdf }: { g: Group; rows: ExpenseRow[]; onEdit: (e: ExpenseRow) => void; onPdf: () => void }) {
  const [dir, setDir] = useState<'desc' | 'asc'>(() => (localStorage.getItem('wn:sort') === 'asc' ? 'asc' : 'desc'))
  const [tag, setTag] = useState('')
  const [payer, setPayer] = useState('')
  const expenses = rows.filter((r) => r.kind === 'expense')
  const shown = expenses.filter((r) => (!tag || r.tag === tag) && (!payer || r.payer === payer))
  const base = baseOf(g)
  const sum = sumUnits(shown, base)
  const days = groupByDate(sortRows(shown, dir), base)
  if (!expenses.length)
    return <div className="empty"><p>まだ支払いがありません。</p><p>「＋ 支払いを追加」から最初の1件を記録しましょう。</p></div>
  return (
    <>
      <div className="total">
        <span>{tag || payer ? '絞り込み合計' : '合計'}<small>{shown.length}件</small></span>
        <strong><Money v={sum} base={base} /></strong>
      </div>
      <div className="tools">
        <select aria-label="並び順" value={dir} onChange={(e) => { setDir(e.target.value as 'asc'); localStorage.setItem('wn:sort', e.target.value) }}>
          <option value="desc">新しい順</option>
          <option value="asc">古い順</option>
        </select>
        <select aria-label="タグで絞り込み" value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="">全タグ</option>
          {tagList(g).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <select aria-label="支払った人で絞り込み" value={payer} onChange={(e) => setPayer(e.target.value)}>
          <option value="">全員</option>
          {ordered(g.members).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
        </select>
        <button onClick={onPdf}>PDF</button>
      </div>
      {!shown.length && <p className="empty">条件に合う支払いはありません。</p>}
      {days.map((d) => (
        <section className="day" key={d.date}>
          <h2><span>{fmtDate(d.date, d.date.slice(0, 4) !== today().slice(0, 4))}</span><span className="day-sum"><Money v={d.total} base={base} /></span></h2>
          {d.items.map((e) => <Row key={e.id} g={g} e={e} onClick={() => onEdit(e)} />)}
        </section>
      ))}
    </>
  )
}

function Row({ g, e, onClick }: { g: Group; e: ExpenseRow; onClick: () => void }) {
  const ids = Object.keys(e.split).filter((id) => e.split[id] > 0)
  const all = ids.length === Object.keys(g.members).length
  const who = all ? '全員' : ids.map((id) => nameOf(g, id)).join('、')
  const t = tagOf(g, e.tag)
  const base = baseOf(g)
  return (
    <button className="item" onClick={onClick}>
      <span className="tag-icon" aria-hidden="true">{t.icon}</span>
      <span className="item-main">
        <b>{e.title}</b>
        <small>{nameOf(g, e.payer)}が支払い ・ {who}の分{e.mode === 'custom' && '(金額指定)'}</small>
        <small>{t.name}</small>
      </span>
      <span className="item-amount">
        <Money v={unitsOf(e, base)} base={base} yen={e.currency === 'JPY' ? e.amount : undefined} />
        {e.currency !== 'JPY' && e.currency !== base.currency && <small>{fmtAmount(e)}</small>}
      </span>
    </button>
  )
}

function Summary({ g, rows }: { g: Group; rows: ExpenseRow[] }) {
  const base = baseOf(g)
  const totals = totalsByMember(rows, base)
  const total = sumUnits(rows, base)
  return (
    <>
      <div className="total"><span>全体の合計</span><strong><Money v={total} base={base} /></strong></div>
      <section className="card">
        <h2>それぞれが支払った合計</h2>
        {ordered(g.members).map((m) => {
          const t = totals[m.id] ?? { paid: 0, owed: 0 }
          return (
            <div className="stat" key={m.id}>
              <div><b>{m.name}</b><strong><Money v={t.paid} base={base} /></strong></div>
              <Bar v={t.paid} max={total} />
              <small>本来の負担額 {fmtUnits(t.owed, base)}{yenRef(t.owed, base) && <span className="yen"> ({yenRef(t.owed, base)})</span>}</small>
            </div>
          )
        })}
      </section>
      <section className="card">
        <h2>タグごとの合計</h2>
        {!total && <p className="muted">まだ支払いがありません。</p>}
        {tagTotals(rows, base).map(([id, v]) => (
          <div className="stat" key={id}>
            <div><b>{tagOf(g, id).icon} {tagOf(g, id).name}</b><strong><Money v={v} base={base} /></strong></div>
            <Bar v={v} max={total} />
          </div>
        ))}
      </section>
    </>
  )
}
/** 基準通貨の金額。外貨が基準のときは円を薄く添える(yen は円で払った場合の正確な額) */
const Money = ({ v, base, yen }: { v: number; base: Base; yen?: number }) => {
  const ref = base.currency === 'JPY' ? '' : yen === undefined ? yenRef(v, base) : fmtYen(yen)
  return <>{fmtUnits(v, base)}{ref && <small className="yen">{ref}</small>}</>
}
const Bar = ({ v, max }: { v: number; max: number }) => (
  <div className="bar" aria-hidden="true"><i style={{ width: `${max ? (v / max) * 100 : 0}%` }} /></div>
)

function Settle({ g, rows, onRecord, onEdit }: {
  g: Group; rows: ExpenseRow[]; onRecord: (e: Expense) => void; onEdit: (e: ExpenseRow) => void
}) {
  const base = baseOf(g)
  const transfers = settle(totalsByMember(rows, base))
  const done = sortRows(rows.filter((r) => r.kind === 'settlement'), 'desc')
  return (
    <>
      <section className="card">
        <h2>精算方法</h2>
        {!transfers.length && <p className="muted">精算の必要はありません。</p>}
        {transfers.map((t) => (
          <div className="transfer" key={t.from + t.to}>
            <p><b>{nameOf(g, t.from)}</b> → <b>{nameOf(g, t.to)}</b><strong><Money v={t.amount} base={base} /></strong></p>
            <button className="secondary" onClick={() => {
              if (confirm(`${nameOf(g, t.from)}から${nameOf(g, t.to)}へ ${fmtUnits(t.amount, base)} を渡したことを記録しますか？`))
                onRecord({
                  kind: 'settlement', title: '精算', payer: t.from, amount: fromUnits(t.amount, base), currency: base.currency, rate: base.rate,
                  mode: 'equal', split: { [t.to]: 1 }, tag: 'other', date: today(), createdAt: Date.now(),
                })
            }}>精算済みにする</button>
          </div>
        ))}
        <p className="muted">割り切れない端数は、支払った人が負担する計算です。</p>
      </section>
      {done.length > 0 && (
        <section className="card">
          <h2>精算の記録</h2>
          {done.map((e) => (
            <button className="item" key={e.id} onClick={() => onEdit(e)}>
              <span className="item-main"><b>{nameOf(g, e.payer)} → {nameOf(g, Object.keys(e.split)[0])}</b><small>{fmtDate(e.date)}</small></span>
              <span className="item-amount"><Money v={unitsOf(e, base)} base={base} yen={e.currency === 'JPY' ? e.amount : undefined} /></span>
            </button>
          ))}
        </section>
      )}
    </>
  )
}

function Share({ g, shared, onClose }: { g: Group; shared: boolean; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const url = location.href
  return (
    <Sheet title="メンバーを招待" onClose={onClose}>
      {!shared && <TrialNote />}
      <p>このリンクを開いた人は、同じグループを見たり編集したりできます。知らない人には渡さないでください。</p>
      <input readOnly aria-label="招待リンク" value={url} onFocus={(e) => e.target.select()} />
      <div className="row">
        <button className="secondary" onClick={() => navigator.clipboard.writeText(url).then(() => setCopied(true), () => alert('リンクを長押ししてコピーしてください'))}>
          {copied ? 'コピーしました' : 'リンクをコピー'}
        </button>
        {'share' in navigator && <button className="primary" onClick={() => navigator.share({ title: g.name, url }).catch(() => {})}>LINEなどで送る</button>}
      </div>
      <h3>iPhoneのホーム画面に追加</h3>
      <ol>
        <li>リンクをSafariで開く</li>
        <li>共有ボタン →「ホーム画面に追加」</li>
        <li>グループが表示されないときは、アプリのホームにある「招待リンクで参加」にリンクを貼り付ける(最初の1回だけ)</li>
      </ol>
    </Sheet>
  )
}

function PdfSheet({ g, rows, onClose }: { g: Group; rows: ExpenseRow[]; onClose: () => void }) {
  const dates = rows.filter((r) => r.kind === 'expense').map((r) => r.date).sort()
  const [from, setFrom] = useState(dates[0])
  const [to, setTo] = useState(dates[dates.length - 1])
  const picked = rows.filter((r) => r.date >= from && r.date <= to)
  const count = picked.filter((r) => r.kind === 'expense').length
  const whole = from <= dates[0] && to >= dates[dates.length - 1]
  return (
    <Sheet title="PDFに書き出す" onClose={onClose}>
      <p>日付ごとの支払いリストに、支払い合計・タグ別合計・精算額を付けて書き出します。</p>
      <div className="row">
        <label>開始日<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>終了日<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      {!whole && <p className="muted">合計と精算額は、この期間だけで計算します。</p>}
      <button className="primary" disabled={!count} onClick={() => {
        // 全期間のときは、最終日より後に記録した精算の送金も反映する
        try { void deliver(makePdf(g, whole ? rows : picked)) } catch (e) { alert(`PDFを作成できませんでした: ${(e as Error).message}`) }
      }}>{count}件をPDFにする</button>
    </Sheet>
  )
}

function Settings({ g, rows, patch, onClose }: {
  g: Group; rows: ExpenseRow[]; patch: (p: Record<string, unknown>) => void; onClose: () => void
}) {
  const [name, setName] = useState(g.name)
  const usedMember = (id: string) => rows.some((r) => r.payer === id || id in r.split)
  const usedTag = (id: string) => rows.some((r) => r.tag === id)
  return (
    <Sheet title="グループの設定" onClose={onClose}>
      <label>グループ名
        <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)}
          onBlur={() => (name.trim() ? name.trim() !== g.name && patch({ name: name.trim() }) : setName(g.name))} />
      </label>
      <MoneySettings g={g} patch={patch} />
      <NameList title="メンバー" items={ordered(g.members)} field="members" used={usedMember} patch={patch} min={2} />
      <NameList title="追加したタグ" items={ordered(g.tags)} field="tags" used={usedTag} patch={patch} min={0} />
    </Sheet>
  )
}

function MoneySettings({ g, patch }: { g: Group; patch: (p: Record<string, unknown>) => void }) {
  const saved = g.money ?? { mode: 'each', currency: 'JPY', rate: 1 }
  const [mode, setMode] = useState(saved.mode)
  const [currency, setCurrency] = useState(saved.currency)
  const [rate, setRate] = useState(saved.currency === 'JPY' ? '' : String(saved.rate))
  const [error, setError] = useState('')
  const r = currency === 'JPY' ? 1 : parseAmount(rate)
  const same = mode === saved.mode && (mode === 'each' || (currency === saved.currency && r === saved.rate))
  return (
    <>
      <h3>通貨とレート</h3>
      <div className="seg" role="group" aria-label="通貨モード">
        <button aria-pressed={mode === 'each'} onClick={() => setMode('each')}>その都度</button>
        <button aria-pressed={mode === 'fixed'} onClick={() => setMode('fixed')}>一括設定</button>
      </div>
      {mode === 'each' ? <p className="muted">支払いごとに通貨とレートを入力します。</p> : (
        <>
          <div className="row">
            <label>グループの通貨
              <select value={currency} onChange={(e) => { setCurrency(e.target.value); setRate('') }}>
                {CURRENCIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
            {currency !== 'JPY' && (
              <label>1 {currency} は何円？
                <input inputMode="decimal" placeholder="例: 150" value={rate} onChange={(e) => setRate(e.target.value)} />
              </label>
            )}
          </div>
          <p className="muted">新しい支払いは最初からこの通貨になります。{currency !== 'JPY' && `合計や精算も ${currency} で表示し、円は参考として添えます。入力済みの ${currency} の支払いも、すべてこのレートで計算し直します。`}</p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="secondary" disabled={same} onClick={() => {
        if (mode === 'fixed' && !(r > 0)) return setError('為替レートを入力してください')
        setError('')
        // その都度モードに戻すときも、次に切り替えるときのために通貨とレートは残す
        patch({ money: mode === 'fixed' ? { mode, currency, rate: r } : { ...saved, mode } })
      }}>{same ? '保存済み' : '通貨の設定を保存'}</button>
    </>
  )
}

function NameList({ title, items, field, used, patch, min }: {
  title: string; items: { id: string; name: string }[]; field: string; used: (id: string) => boolean
  patch: (p: Record<string, unknown>) => void; min: number
}) {
  const [text, setText] = useState('')
  const add = () => {
    const n = text.trim()
    if (!n) return
    if (items.some((i) => i.name === n)) return alert('同じ名前があります')
    patch({ [`${field}.${newId(8)}`]: { name: n, order: Date.now() } })
    setText('')
  }
  return (
    <>
      <h3>{title}</h3>
      {items.map((i) => (
        <div className="row" key={i.id}>
          <input key={i.name} aria-label={`${i.name}の名前`} maxLength={20} defaultValue={i.name} onBlur={(e) => {
            const n = e.target.value.trim()
            if (!n || items.some((x) => x.id !== i.id && x.name === n)) e.target.value = i.name
            else if (n !== i.name) patch({ [`${field}.${i.id}.name`]: n })
          }} />
          <button className="text danger" onClick={() => {
            if (used(i.id)) return alert(`「${i.name}」は支払いの記録で使われているため削除できません`)
            if (items.length <= min) return alert(`${title}は${min}人以上必要です`)
            if (confirm(`「${i.name}」を削除しますか？`)) patch({ [`${field}.${i.id}`]: null })
          }}>削除</button>
        </div>
      ))}
      <div className="row">
        <input aria-label={`${title}に追加`} maxLength={20} placeholder="新しい名前" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="secondary" onClick={add}>追加</button>
      </div>
    </>
  )
}
