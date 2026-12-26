import { useRef, useState } from 'react'
import { FileUp } from 'lucide-react'

export function FileDrop({ label, hint, accept, onFile, disabled, stacked, children }: {
  label: string
  hint: string
  accept: string
  onFile: (file: File) => void
  disabled?: boolean
  stacked?: boolean
  children?: React.ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const depth = useRef(0)
  const [dragging, setDragging] = useState(false)
  return <div
    className={'stack min-w-0 rounded-control border border-dashed p-3 ' +
      (dragging && !disabled ? 'border-accent bg-surface-3' : 'border-border-strong bg-surface-1')}
    onDragEnter={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      depth.current++
      setDragging(true)
    }}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
    }}
    onDragLeave={() => {
      depth.current = Math.max(0, depth.current - 1)
      if (!depth.current) setDragging(false)
    }}
    onDrop={event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      depth.current = 0
      setDragging(false)
      const file = event.dataTransfer.files[0]
      if (file && !disabled) onFile(file)
    }}
  >
    <h3>{label}</h3>
    <p className="text-muted-foreground text-sm">{hint}</p>
    <input ref={input} hidden type="file" accept={accept} onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file && !disabled) onFile(file)
    }} />
    <div className={stacked ? 'grid gap-2' : 'row flex-wrap'}>
      <button type="button" className={stacked ? 'primary min-h-11' : 'min-h-11'} aria-label={label + ' のファイルを選択'}
        disabled={disabled} onClick={() => input.current?.click()}><FileUp />ファイルを選択</button>
      {children}
    </div>
  </div>
}
