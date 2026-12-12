import { Modal } from './common'
export function ConfirmDialog({
  title,
  close,
  confirm,
}: {
  title: string
  close: () => void
  confirm: () => void
}) {
  return (
    <Modal title={title} close={close}>
      <div className="actions">
        <button onClick={close}>キャンセル</button>
        <button className="text-destructive" onClick={confirm}>
          削除
        </button>
      </div>
    </Modal>
  )
}
