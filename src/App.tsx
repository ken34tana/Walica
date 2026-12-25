import { useEffect, useState } from 'react'
import { newId, parseGroupId } from './calc'
import { GroupView } from './GroupView'
import type { Store } from './store'
import type { Group } from './types'

interface Recent { id: string; name: string }
const RECENT = 'wn:recent'
const loadRecent = (): Recent[] => JSON.parse(localStorage.getItem(RECENT) ?? '[]')
const saveRecent = (r: Recent[]) => localStorage.setItem(RECENT, JSON.stringify(r))
const gidFromUrl = () => parseGroupId(location.search)

export function App({ store }: { store: Store }) {
  const [gid, setGid] = useState(gidFromUrl)
  useEffect(() => {
    const f = () => setGid(gidFromUrl())
    addEventListener('popstate', f)
    return () => removeEventListener('popstate', f)
  }, [])
  const go = (id: string | null) => {
    history.pushState(null, '', id ? `?g=${id}` : location.pathname)
    setGid(id)
    scrollTo(0, 0)
  }
  if (!gid) return <Home store={store} go={go} />
  return (
    <GroupView
      key={gid} store={store} gid={gid} onHome={() => go(null)}
      onLoaded={(name) => saveRecent([{ id: gid, name }, ...loadRecent().filter((r) => r.id !== gid)])}
    />
  )
}

function Home({ store, go }: { store: Store; go: (id: string) => void }) {
  const [recent, setRecent] = useState(loadRecent)
  const [name, setName] = useState('')
  const [members, setMembers] = useState(['', ''])
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const names = members.map((m) => m.trim()).filter(Boolean)

  const create = () => {
    if (!name.trim()) return setError('グループ名を入力してください')
    if (names.length < 2) return setError('メンバーを2人以上入力してください')
    if (new Set(names).size < names.length) return setError('同じ名前のメンバーがいます')
    const id = newId()
    const g: Group = {
      name: name.trim(), tags: {}, createdAt: Date.now(),
      members: Object.fromEntries(names.map((n, order) => [newId(8), { name: n, order }])),
    }
    store.createGroup(id, g).catch((e) => alert(`グループを保存できませんでした: ${e.message}`))
    go(id)
  }
  const join = () => {
    const id = parseGroupId(link)
    if (id) go(id)
    else setError('招待リンクを正しく貼り付けてください')
  }

  return (
    <main className="home">
      <h1>割り勘ノート</h1>
      <p className="lead">立て替えを記録して、最後にまとめて精算。</p>
      {!store.shared && <TrialNote />}
      {error && <p className="error" role="alert">{error}</p>}

      {recent.length > 0 && (
        <section className="card">
          <h2>グループを開く</h2>
          {recent.map((r) => (
            <div className="recent" key={r.id}>
              <button className="recent-open" onClick={() => go(r.id)}>{r.name}</button>
              <button className="icon" aria-label={`${r.name}を一覧から外す`} onClick={() => {
                if (!confirm(`「${r.name}」をこの端末の一覧から外しますか？\n(データは消えません。再度開くには招待リンクが必要です)`)) return
                const next = recent.filter((x) => x.id !== r.id)
                saveRecent(next)
                setRecent(next)
              }}>×</button>
            </div>
          ))}
        </section>
      )}

      <section className="card">
        <h2>招待リンクで参加</h2>
        <div className="row">
          <input aria-label="招待リンク" placeholder="受け取ったリンクを貼り付け" value={link} onChange={(e) => setLink(e.target.value)} />
          <button className="secondary" onClick={join}>参加</button>
        </div>
      </section>

      <section className="card">
        <h2>新しいグループ</h2>
        <label>グループ名
          <input maxLength={60} placeholder="例: 沖縄旅行" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <span className="label">メンバー</span>
        {members.map((m, i) => (
          <input key={i} aria-label={`メンバー${i + 1}`} maxLength={20} placeholder={`${i + 1}人目の名前`} value={m}
            onChange={(e) => setMembers(members.map((x, j) => (j === i ? e.target.value : x)))} />
        ))}
        {members.length < 50 && <button className="text" onClick={() => setMembers([...members, ''])}>＋ メンバーを追加</button>}
        <button className="primary" onClick={create}>グループを作成</button>
      </section>
    </main>
  )
}

export const TrialNote = () => (
  <p className="notice">お試しモードです。データはこの端末だけに保存され、ほかの端末とは共有されません。</p>
)
