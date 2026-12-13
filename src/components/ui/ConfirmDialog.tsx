import { TriangleAlert } from 'lucide-react'
import { Modal } from './common'

export function ConfirmDialog({
  title,
  description,
  actionLabel,
  close,
  confirm,
}: {
  title: string
  description?: string
  /** 何が起きるかを動詞で書く(例: 作品を削除) */
  actionLabel: string
  close: () => void
  confirm: () => void
}) {
  return (
    <Modal alert title={title} description={description} close={close}>
      <div className="actions">
        <button onClick={close}>キャンセル</button>
        <button className="destructive" onClick={confirm}>
          <TriangleAlert />
          {actionLabel}
        </button>
      </div>
    </Modal>
  )
}
