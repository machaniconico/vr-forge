import { useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { fail, toast } from '@/components/ui/common'
import { errorMessage, formatBytes } from '@/core/display'
import {
  buildPreflightMarkdown, evaluateStorePreflight, preflightNote, statusLabels, stores, submissionLabels,
  type StoreTarget,
} from '@/core/storePreflight'
import {
  adbPickApkFile, exportTextFile, getPlatformCapabilities, inspectApkArchive, type ApkInspectionReport,
} from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'

const tones = { pass: 'ok', warn: 'warn', fail: 'error', pending: 'off' } as const

export function ArchiveDetails({ apk }: { apk: ApkInspectionReport }) {
  const { categories, badging } = apk
  const groups = [
    ['ネイティブライブラリ', categories.nativeLibsBytes],
    ['アセット・リソース', categories.assetsAndResBytes],
    ['DEX', categories.dexBytes],
    ['その他', categories.otherBytes],
  ] as const
  const total = groups.reduce((sum, [, bytes]) => sum + bytes, 0)
  return <div className="stack wrap-anywhere">
    <div className="row flex-wrap">
      <strong>{apk.fileName}</strong>
      <span className="num">{formatBytes(apk.fileSizeBytes)} / 展開時 {formatBytes(apk.uncompressedSizeBytes)} / {apk.entryCount} 件</span>
    </div>
    <div className="row flex-wrap">
      ABI {apk.abis.length ? apk.abis.map(abi => <span key={abi} className="num rounded-chip bg-surface-3 px-2 py-1">{abi}</span>) : '未検出'}
      <span>検出結果　{apk.detectedEngines.join(' / ') || '該当なし'}</span>
    </div>
    {badging ? <div>
      <p>{badging.packageName}　バージョン {badging.versionName ?? '不明'}　最小 SDK {badging.minSdkVersion ?? '不明'}　対象 SDK {badging.targetSdkVersion ?? '不明'}</p>
      <p>権限　{badging.permissions.join(' / ') || 'なし'}</p>
    </div> : <p className="text-muted-foreground">aapt2 によるパッケージ情報は取得できませんでした。</p>}
    <figure>
      <figcaption className="mb-2">圧縮後の容量内訳</figcaption>
      {groups.map(([name, bytes]) => <div key={name} className="grid grid-cols-2 items-center gap-2 py-1 sm:grid-cols-3">
        <span>{name}</span>
        <div aria-hidden className="col-span-2 row-start-2 h-2 bg-surface-3 sm:col-span-1 sm:row-auto">
          <div className="h-full bg-muted-foreground" style={{ width: (total ? bytes / total * 100 : 0) + '%' }} />
        </div>
        <span className="num text-right">{formatBytes(bytes)}</span>
      </div>)}
    </figure>
    <details>
      <summary>圧縮サイズの大きいファイル（上位 {apk.largestEntries.length} 件）</summary>
      <table className="table-fixed">
        <thead><tr><th scope="col" className="w-1/2">パス</th><th scope="col">圧縮後</th><th scope="col">展開時</th></tr></thead>
        <tbody>{apk.largestEntries.map((entry, i) => <tr key={i} className="num">
          <td>{entry.path}</td><td>{formatBytes(entry.compressedBytes)}</td><td>{formatBytes(entry.uncompressedBytes)}</td>
        </tr>)}</tbody>
      </table>
    </details>
  </div>
}

export function PreflightAuditPanel() {
  const benchmarks = useAppStore(s => s.benchmarks)
  const [target, setTarget] = useState<StoreTarget>('meta-horizon')
  const [apk, setApk] = useState<ApkInspectionReport>()
  const [checked, setChecked] = useState<Partial<Record<StoreTarget, Record<string, boolean>>>>({})
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const report = evaluateStorePreflight(target, { apk, benchmarks, checklistOverrides: checked[target] })
  const { summary, status } = report
  const automatic = report.checks.filter(c => !c.manual)
  const pendingApk = automatic.filter(c => target === 'meta-horizon' && !apk && c.id !== 'performance')

  async function inspect() {
    setBusy('APK を選択中')
    try {
      const path = await adbPickApkFile()
      if (!path) return
      setBusy('APK を解析中')
      setError('')
      setApk(undefined)
      setChecked(current => ({ ...current, 'meta-horizon': {} }))
      setApk(await inspectApkArchive(path))
    } catch (e) {
      setError(errorMessage(e, 'APK の解析に失敗しました'))
    } finally { setBusy('') }
  }

  async function output(save: boolean) {
    setBusy(save ? '保存中' : 'コピー中')
    try {
      const text = buildPreflightMarkdown(report)
      if (save) {
        if (await exportTextFile(target + '-preflight.md', text)) toast('チェックシートを保存しました')
      } else {
        await navigator.clipboard.writeText(text)
        toast('チェックシートをコピーしました')
      }
    } catch (e) { fail(e) } finally { setBusy('') }
  }

  return <section className="panel scroll pad flex-1 min-h-0" aria-label="ストア審査プリフライト">
    <div className="stack max-w-[920px] mx-auto !gap-2">
      <div className="spread flex-wrap gap-2">
        <label className="flex-wrap min-w-0">提出先
          <select className="max-w-full" value={target} disabled={!!busy} onChange={e => setTarget(e.target.value as StoreTarget)}>
            {Object.entries(stores).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="actions">
          <button disabled={!!busy} onClick={() => output(false)}>Markdown をコピー</button>
          <button disabled={!!busy} onClick={() => output(true)}>Markdown を保存</button>
        </div>
      </div>
      <div role="status" className="row flex-wrap">
        <h2><StatusIndicator tone={tones[status]}>{submissionLabels[status]}</StatusIndicator></h2>
        <span className="num">合格 {summary.pass} / 注意 {summary.warn} / 不合格 {summary.fail} / 未確認 {summary.pending}</span>
        {busy}
      </div>
      <p className="text-muted-foreground">{preflightNote}</p>
      {target === 'meta-horizon' && <>
        {getPlatformCapabilities().platform === 'desktop' ?
          <div><button className="primary" disabled={!!busy} onClick={inspect}>APK を選択して静的解析</button></div> :
          <p>APK の静的解析はデスクトップ版で利用できます。Web 版では手動確認とレポート出力ができます。</p>}
        {error && !busy && <InlineError message={error} retry={inspect} label="選び直す" />}
        {apk && <ArchiveDetails apk={apk} />}
      </>}
      <h3>自動判定</h3>
      <p className="text-muted-foreground">最新の実測記録を使います。FPS 不足・フレーム時間超過は 5% 以内なら注意、5% を超えると不合格です。</p>
      {target === 'vrchat' && <p className="text-muted-foreground">推定ランクは Good 以上で合格、Medium・Poor は注意、Very Poor は不合格です。</p>}
      <ul className="divide-y divide-border">
        {pendingApk.length > 0 && <li className="flex items-baseline gap-4 py-2">
          <span className="w-20 shrink-0"><StatusIndicator tone="off">未確認</StatusIndicator></span>
          <div>
            <h3>APK の解析が必要な項目（{pendingApk.length} 件）</h3>
            <ul className="grid sm:grid-cols-2 gap-1 mt-2 text-muted-foreground">
              {pendingApk.map(c => <li key={c.id}>{c.label}</li>)}
            </ul>
          </div>
        </li>}
        {automatic.filter(c => !pendingApk.includes(c)).map(c => <li key={c.id} className="flex items-baseline gap-4 py-1.5">
          <span className="w-20 shrink-0"><StatusIndicator tone={tones[c.status]}>{statusLabels[c.status]}</StatusIndicator></span>
          <div className="grid flex-1 sm:grid-cols-[minmax(12rem,40%)_1fr] gap-x-3 wrap-anywhere">
            <span>{c.label}</span><span className="text-muted-foreground">{c.detail}</span>
          </div>
        </li>)}
      </ul>
      <h3>手動確認</h3>
      <div>{report.checks.filter(c => c.manual).map(c => <label key={c.id} className="min-h-11 cursor-pointer text-foreground">
        <input type="checkbox" disabled={!!busy} checked={c.status === 'pass'} onChange={e => {
          const value = e.target.checked
          setChecked(current => ({ ...current, [target]: { ...current[target], [c.id]: value } }))
        }} />
        {c.label}
      </label>)}</div>
    </div>
  </section>
}
