import { useEffect, useRef, type ReactNode } from 'react'

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="sheet-head">
        <h2>{title}</h2>
        <button className="text" onClick={onClose}>閉じる</button>
      </div>
      <div className="sheet-body">{children}</div>
    </dialog>
  )
}
