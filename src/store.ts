import type { Expense, ExpenseRow, Group } from './types'
import { firebaseConfig } from './firebase-config'

export interface Snapshot<T> { data: T; pending: boolean; offline: boolean }
export interface Store {
  shared: boolean
  watchGroup(gid: string, cb: (s: Snapshot<Group | null>) => void, err: (e: Error) => void): () => void
  watchExpenses(gid: string, cb: (s: Snapshot<ExpenseRow[]>) => void, err: (e: Error) => void): () => void
  createGroup(gid: string, g: Group): Promise<void>
  /** "members.<id>" のようなフィールドパス単位で更新する(null は削除)。2台の同時編集で上書きし合わないため。 */
  patchGroup(gid: string, patch: Record<string, unknown>): Promise<void>
  putExpense(gid: string, id: string, e: Expense): Promise<void>
  removeExpense(gid: string, id: string): Promise<void>
}

/** お試しモード: Firebase 未設定のとき、この端末の localStorage にだけ保存する */
function localStore(): Store {
  type Doc = { group: Group; expenses: Record<string, Expense> }
  const key = (gid: string) => `wn:data:${gid}`
  const load = (gid: string): Doc | null => JSON.parse(localStorage.getItem(key(gid)) ?? 'null')
  const subs = new Set<() => void>()
  addEventListener('storage', () => subs.forEach((f) => f()))
  const mutate = async (gid: string, f: (d: Doc) => void) => {
    const d = load(gid)
    if (!d) throw new Error('グループが見つかりません')
    f(d)
    localStorage.setItem(key(gid), JSON.stringify(d))
    subs.forEach((s) => s())
  }
  const watch = (f: () => void) => {
    subs.add(f)
    f()
    return () => void subs.delete(f)
  }
  return {
    shared: false,
    watchGroup: (gid, cb) => watch(() => cb({ data: load(gid)?.group ?? null, pending: false, offline: false })),
    watchExpenses: (gid, cb) =>
      watch(() => cb({
        data: Object.entries(load(gid)?.expenses ?? {}).map(([id, e]) => ({ ...e, id })),
        pending: false, offline: false,
      })),
    createGroup: async (gid, group) => localStorage.setItem(key(gid), JSON.stringify({ group, expenses: {} })),
    patchGroup: (gid, patch) =>
      mutate(gid, (d) => {
        for (const [path, v] of Object.entries(patch)) {
          const ks = path.split('.')
          const last = ks.pop()!
          const o = ks.reduce((x: any, k) => x[k], d.group)
          if (v === null) delete o[last]
          else o[last] = v
        }
      }),
    putExpense: (gid, id, e) => mutate(gid, (d) => void (d.expenses[id] = e)),
    removeExpense: (gid, id) => mutate(gid, (d) => void delete d.expenses[id]),
  }
}

async function firestoreStore(emulator: boolean): Promise<Store> {
  const { initializeApp } = await import('firebase/app')
  const fs = await import('firebase/firestore')
  const app = initializeApp(emulator ? { projectId: 'demo-warikan', apiKey: 'demo' } : firebaseConfig)
  // 端末内キャッシュを有効にし、圏外でも閲覧・入力できるようにする(復帰時に自動送信)
  const db = fs.initializeFirestore(app, {
    localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }),
  })
  if (emulator) fs.connectFirestoreEmulator(db, '127.0.0.1', 8080)
  const g = (gid: string) => fs.doc(db, 'groups', gid)
  const e = (gid: string, id: string) => fs.doc(db, 'groups', gid, 'expenses', id)
  const opt = { includeMetadataChanges: true }
  // 作成の書き込みと最初の読み取りが競合すると「存在しない」が端末に残ることがあるため、
  // 作成直後は書き込みの完了(圏外なら最長3秒)を待ってから購読する
  const creating = new Map<string, { group: Group; settled: Promise<unknown> }>()
  return {
    shared: true,
    watchGroup: (gid, cb, err) => {
      let stop: (() => void) | undefined
      let closed = false
      const start = () => {
        if (closed) return
        stop = fs.onSnapshot(g(gid), opt, (s) =>
          cb({
            data: s.exists() ? (s.data() as Group) : null,
            pending: s.metadata.hasPendingWrites, offline: s.metadata.fromCache,
          }), err)
      }
      const c = creating.get(gid)
      if (c) {
        cb({ data: c.group, pending: true, offline: false })
        c.settled.then(start)
      } else start()
      return () => { closed = true; stop?.() }
    },
    watchExpenses: (gid, cb, err) =>
      fs.onSnapshot(fs.collection(db, 'groups', gid, 'expenses'), opt, (s) =>
        cb({
          data: s.docs.map((d) => ({ ...(d.data() as Expense), id: d.id })),
          pending: s.metadata.hasPendingWrites, offline: s.metadata.fromCache,
        }), err),
    createGroup: (gid, group) => {
      const write = fs.setDoc(g(gid), group)
      const timeout = new Promise((done) => setTimeout(done, 3000))
      const settled = Promise.race([write.catch(() => {}), timeout]).then(() => creating.delete(gid))
      creating.set(gid, { group, settled })
      return write
    },
    patchGroup: (gid, patch) =>
      fs.updateDoc(g(gid), Object.fromEntries(
        Object.entries(patch).map(([k, v]) => [k, v === null ? fs.deleteField() : v]),
      )),
    putExpense: (gid, id, v) => fs.setDoc(e(gid, id), v),
    removeExpense: (gid, id) => fs.deleteDoc(e(gid, id)),
  }
}

export function openStore(): Promise<Store> {
  const emulator = import.meta.env.VITE_FIRESTORE_EMULATOR === '1'
  return emulator || firebaseConfig.projectId ? firestoreStore(emulator) : Promise.resolve(localStore())
}
