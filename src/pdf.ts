import { baseOf, fmtAmount, fmtDate, fmtUnits, fmtYen, groupByDate, nameOf, ordered, settle, sortRows, sumUnits, tagOf, tagTotals, today, totalsByMember, unitsOf, yenRef } from './calc'
import type { ExpenseRow, Group } from './types'

// 日本語フォント(数MB)を同梱せずに済むよう、端末のフォントで canvas に描いた A4 ページを
// JPEG として PDF に埋め込む。
const W = 595, H = 842, M = 40, SCALE = 2.5
const FONT = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Noto Sans JP","Noto Sans CJK JP",sans-serif'

export function renderPages(g: Group, rows: ExpenseRow[]): HTMLCanvasElement[] {
  const base = baseOf(g)
  const FAINT = '#9aa49f'
  const pages: HTMLCanvasElement[] = []
  let c!: CanvasRenderingContext2D
  let y = 0
  const newPage = () => {
    const cv = document.createElement('canvas')
    cv.width = Math.round(W * SCALE)
    cv.height = Math.round(H * SCALE)
    c = cv.getContext('2d')!
    c.scale(SCALE, SCALE)
    c.fillStyle = '#fff'
    c.fillRect(0, 0, W, H)
    c.textBaseline = 'alphabetic'
    pages.push(cv)
    y = M
  }
  const room = (h: number) => { if (y + h > H - M - 14) newPage() }
  const text = (s: string, x: number, o: { size?: number; bold?: boolean; color?: string; right?: boolean; max?: number } = {}) => {
    c.font = `${o.bold ? 700 : 400} ${o.size ?? 10}px ${FONT}`
    c.fillStyle = o.color ?? '#1c2723'
    c.textAlign = o.right ? 'right' : 'left'
    if (o.max && c.measureText(s).width > o.max) {
      while (s && c.measureText(s + '…').width > o.max) s = [...s].slice(0, -1).join('')
      s += '…'
    }
    c.fillText(s, x, y)
  }
  const line = (color: string) => {
    c.fillStyle = color
    c.fillRect(M, y, W - 2 * M, 0.7)
  }
  const section = (s: string) => {
    room(60)
    y += 26
    text(s, M, { size: 12, bold: true, color: '#0f5c4e' })
    y += 7
    line('#0f5c4e')
    y += 15
  }
  const pair = (l: string, v: number | null, sub = '') => {
    room(18)
    text(l, M + 4, { max: 220 })
    const ref = v === null ? '' : yenRef(v, base)
    if (ref) text(ref, W - M - 90, { size: 8, color: FAINT, right: true })
    if (sub) text(sub, W - M - (ref ? 170 : 100), { size: 8.5, color: '#66736d', right: true })
    if (v !== null) text(fmtUnits(v, base), W - M - 4, { bold: true, right: true })
    y += 17
  }

  const asc = sortRows(rows.filter((r) => r.kind === 'expense'), 'asc')
  const days = groupByDate(asc, base)

  newPage()
  y += 14
  text(g.name, M, { size: 19, bold: true, max: W - 2 * M })
  y += 19
  const span = days.length ? `${fmtDate(days[0].date, true)} 〜 ${fmtDate(days[days.length - 1].date, true)}` : '支払いなし'
  text(`${span} / ${asc.length}件`, M, { size: 9.5, color: '#66736d' })
  const sum = sumUnits(asc, base)
  text(`合計 ${fmtUnits(sum, base)}`, W - M, { size: 14, bold: true, right: true })
  if (base.currency !== 'JPY') {
    y += 13
    text(`1 ${base.currency} = ${base.rate}円で換算`, M, { size: 8, color: FAINT })
    text(yenRef(sum, base), W - M, { size: 8.5, color: FAINT, right: true })
  }

  section('日付ごとの支払い')
  const heading = (d: (typeof days)[number], cont: boolean) => {
    c.fillStyle = '#e8f0ec'
    c.fillRect(M, y - 12, W - 2 * M, 18)
    text(fmtDate(d.date, true) + (cont ? '(続き)' : ''), M + 6, { bold: true })
    text(`小計 ${fmtUnits(d.total, base)}`, W - M - 6, { bold: true, right: true })
    text(yenRef(d.total, base), W - M - 120, { size: 8, color: FAINT, right: true })
    y += 21
  }
  for (const d of days) {
    room(52)
    heading(d, false)
    for (const e of d.items) {
      const n = pages.length
      room(28)
      if (pages.length > n) { y += 12; heading(d, true) }
      text(e.title, M + 6, { max: 230 })
      text(tagOf(g, e.tag).name, M + 250, { size: 9, color: '#66736d', max: 70 })
      text(`${nameOf(g, e.payer)} が支払い`, M + 330, { size: 9, color: '#66736d', max: 100 })
      text(fmtUnits(unitsOf(e, base), base), W - M - 6, { right: true })
      y += 11
      const who = ordered(g.members).filter((m) => e.split[m.id] > 0).map((m) => m.name).join('、')
      if (base.currency !== 'JPY')
        text(e.currency === 'JPY' ? fmtYen(e.amount) : yenRef(unitsOf(e, base), base), W - M - 6, { size: 7.5, color: FAINT, right: true })
      text(`対象: ${who}${e.currency === 'JPY' || e.currency === base.currency ? '' : ` / ${fmtAmount(e)}(1 ${e.currency} = ${e.rate}円)`}`,
        M + 6, { size: 7.5, color: '#8a958f', max: W - 2 * M - 92 })
      y += 6
      line('#e3e8e5')
      y += 13
    }
    y += 6
  }

  const totals = totalsByMember(rows, base)
  section('それぞれが支払った合計')
  for (const m of ordered(g.members)) {
    const t = totals[m.id]
    pair(m.name, t?.paid ?? 0, `負担額 ${fmtUnits(t?.owed ?? 0, base)}`)
  }
  section('タグごとの合計')
  for (const [id, v] of tagTotals(asc, base)) pair(tagOf(g, id).name, v)
  section('精算')
  const ts = settle(totals)
  if (!ts.length) pair('精算は不要です', null)
  for (const t of ts) pair(`${nameOf(g, t.from)} → ${nameOf(g, t.to)}`, t.amount)

  pages.forEach((p, i) => {
    c = p.getContext('2d')!
    y = H - 24
    text(`${today()} 作成`, M, { size: 8, color: '#8a958f' })
    text(`${i + 1} / ${pages.length}`, W - M, { size: 8, color: '#8a958f', right: true })
  })
  return pages
}

/** JPEG を1ページ1枚で並べた最小構成の PDF を組み立てる */
export function buildPdf(images: { jpeg: Uint8Array; w: number; h: number }[]) {
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let pos = 0
  const put = (d: string | Uint8Array) => {
    const b = typeof d === 'string' ? enc.encode(d) : d
    parts.push(b)
    pos += b.length
  }
  const obj = (n: number, body: () => void) => {
    offsets[n] = pos
    put(`${n} 0 obj\n`)
    body()
    put('\nendobj\n')
  }
  put('%PDF-1.4\n')
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'))
  obj(2, () => put(`<</Type/Pages/Count ${images.length}/Kids[${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`))
  images.forEach((im, i) => {
    const n = 3 + i * 3
    const draw = `q ${W} 0 0 ${H} 0 0 cm /I Do Q`
    obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`))
    obj(n + 1, () => put(`<</Length ${draw.length}>>\nstream\n${draw}\nendstream`))
    obj(n + 2, () => {
      put(`<</Type/XObject/Subtype/Image/Width ${im.w}/Height ${im.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${im.jpeg.length}>>\nstream\n`)
      put(im.jpeg)
      put('\nendstream')
    })
  })
  const xref = pos
  const count = 3 + images.length * 3
  put(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let i = 1; i < count; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  put(`trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}

export function makePdf(g: Group, rows: ExpenseRow[]) {
  const blob = buildPdf(renderPages(g, rows).map((cv) => {
    const b64 = cv.toDataURL('image/jpeg', 0.88).split(',')[1]
    return { jpeg: Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)), w: cv.width, h: cv.height }
  }))
  return new File([blob], `${g.name.replace(/[\\/:*?"<>|]/g, '_')}_${today()}.pdf`, { type: 'application/pdf' })
}

/** iPhone では共有シート(「ファイル」に保存・LINE・プリント等)、非対応環境ではダウンロード */
export async function deliver(file: File) {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
