import { useEffect, useState } from 'react'
import { Undo2 } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { InlineError } from '@/components/ui/InlineError'
import { toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import { buildUnifiedDiff, suggestProjectPatches } from '@/core/projectPatch'
import { applyProjectPatch, listProjectPatchBackups, readProjectTextFile, rollbackProjectPatch, type ProjectAuditReport } from '@/lib/tauriBridge'

interface Preview {
  title: string
  relativePath: string
  before: string | null
  content: string
  diff: string
}

type PatchAction = { patch: Preview } | { backupId: string }

export function ProjectPatchPanel({ root, report, disabled, lock, refresh }: {
  root: string
  report: ProjectAuditReport
  disabled: boolean
  lock: (busy: boolean) => void
  refresh: () => Promise<void>
}) {
  const [version, reload] = useState(0)
  const [items, setItems] = useState<Preview[]>()
  const [pending, confirm] = useState<PatchAction>()
  const [problem, setProblem] = useState('')
  const [history, setHistory] = useState<{ root: string; ids: string[] }>()
  const [historyProblem, setHistoryProblem] = useState('')
  const [running, setRunning] = useState(false)
  const backups = history?.root === root ? history.ids : undefined
  const backup = backups?.[0]
  const actionsDisabled = running || disabled || !backups
  const error = [problem, historyProblem].filter(Boolean).join(' / ')

  useEffect(() => {
    let active = true
    setHistory(undefined)
    setHistoryProblem('')
    void listProjectPatchBackups(root).then(ids => {
      if (active) setHistory({ root, ids })
    }).catch(e => {
      if (active) setHistoryProblem(errorMessage(e, 'バックアップ履歴を読み込めませんでした'))
    })
    return () => { active = false }
  }, [root, version])

  useEffect(() => {
    let active = true
    setItems(undefined)
    setProblem('')
    confirm(undefined)
    const candidates = suggestProjectPatches(report)
    void Promise.allSettled(candidates.map(async ({ title, relativePath, transform }) => {
      const before = await readProjectTextFile(root, relativePath)
      const content = transform(before)
      return { title, relativePath, before, content, diff: buildUnifiedDiff(before ?? '', content, relativePath) }
    })).then(results => {
      if (!active) return
      setItems(results.flatMap(r => r.status === 'fulfilled' && r.value.diff ? [r.value] : []))
      setProblem(results.flatMap((r, i) => r.status === 'rejected'
        ? [candidates[i].relativePath + ' ' + errorMessage(r.reason, '設定を読み込めませんでした')] : []).join(' / '))
    })
    return () => { active = false }
  }, [root, report, version])

  async function change(action: PatchAction) {
    if (running || disabled || !backups || ('backupId' in action && action.backupId !== backup)) return
    confirm(undefined)
    setProblem('')
    setRunning(true)
    lock(true)
    try {
      if ('patch' in action) {
        const { relativePath, content, before } = action.patch
        const result = await applyProjectPatch(root, [{ relativePath, content }], [before])
        setHistory({ root, ids: [result.backupId, ...backups] })
        toast('バックアップを作成し、設定を適用しました')
      } else {
        await rollbackProjectPatch(root, action.backupId)
        setHistory({ root, ids: backups.slice(1) })
        toast('適用前の状態に戻しました')
      }
      setItems([])
      await refresh()
    } catch (e) {
      setProblem(errorMessage(e, '設定を変更できませんでした'))
    } finally {
      lock(false)
      setRunning(false)
    }
  }

  return <section className="stack min-w-0 border-t pt-3" aria-label="推奨設定パッチ">
    <h3>推奨設定パッチ</h3>
    <div role="status">
      <StatusIndicator tone={running ? 'off' : error ? 'warn' : !items || !backups ? 'off' : 'ok'}>
        {running ? '設定を更新中' : error ? '要確認' : !backups ? 'バックアップ履歴を確認中' :
          !items ? '差分を確認中' : items.length ? `変更候補 ${items.length} 件` : '変更候補なし'}
      </StatusIndicator>
    </div>
    {backup && <div className="stack">
      <p className="num break-all text-muted-foreground">.vr-forge-backups/{backup}/</p>
      <button className="min-h-11" disabled={actionsDisabled} onClick={() => confirm({ backupId: backup })}>
        <Undo2 />直前のパッチをロールバック
      </button>
    </div>}
    {error && !running && <InlineError message={error} retry={() => reload(n => n + 1)} />}
    {items?.map(item => <article key={item.relativePath} className="stack min-w-0">
      <h4>{item.title}</h4>
      <p className="num break-all">{item.before === null ? '新規作成' : '変更'} · {item.relativePath}</p>
      <pre tabIndex={0} aria-label={item.relativePath + ' の Unified Diff'} className="num max-h-64 overflow-auto rounded border bg-surface-0 p-3"><code>{item.diff}</code></pre>
      <button className="min-h-11" disabled={actionsDisabled} onClick={() => confirm({ patch: item })}>適用</button>
    </article>)}
    {pending && ('patch' in pending
      ? <ConfirmDialog title="設定パッチを適用しますか？"
        description={`${root}/${pending.patch.relativePath} を${pending.patch.before === null ? '新規作成' : '変更'}します。復元用データを .vr-forge-backups に保存します。`}
        actionLabel="バックアップして適用" close={() => confirm(undefined)} confirm={() => void change(pending)} />
      : <ConfirmDialog title="直前のパッチをロールバックしますか？"
        description={`.vr-forge-backups/${pending.backupId}/ から適用前の設定を復元し、このパッチで作成したファイルを削除します。`}
        actionLabel="ロールバック" close={() => confirm(undefined)} confirm={() => void change(pending)} />)}
  </section>
}
