import { useEffect, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, copyCode, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import { buildUnityDeployFiles, unityEntry, type DeployAssetFile, type UnityDeployPlanItem } from '@/core/unityDirectDeploy'
import { buildUnityPackage } from '@/core/unityPackage'
import { evaluateUnityQuestAudit, generateQuestAuditFixBundle, SAMPLE_UNITY_QUEST_AUDIT } from '@/core/unityQuestAudit'
import {
  deployUnityAssets, exportTextFile, exportUnityPackage, listUnityDeployBackups, previewUnityDeploy, rollbackUnityDeploy,
  scanUnityQuestAudit, type UnityQuestAuditScan,
} from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const rootFolder = 'Assets/VRForge/QuestAudit'
const categories = [
  ['materials', '非対応・未確認のシェーダー'], ['textures', '最適化対象のテクスチャ'],
  ['meshes', '大容量メッシュ'], ['audio', '大容量音声'],
  ['animators', 'Animator・Write Defaults (WD)'], ['prefabs', 'Prefab・Avatar 構成'],
] as const
const statusLabels = { ok: '指摘なし', warn: '要確認', critical: '要対応' }
const planLabels = { create: '新規', overwrite: '上書き', unchanged: '変更なし' }
type Props = { root?: string; disabled?: boolean; lock?: (value: boolean) => void }
type Preview = { plan: UnityDeployPlanItem[]; files: DeployAssetFile[] }

export function UnityQuestAuditPanel({ root, disabled, lock }: Props) {
  const [sample, setSample] = useState(false)
  const [result, setResult] = useState<UnityQuestAuditScan>()
  const [activity, setActivity] = useState('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Preview>()
  const [backup, setBackup] = useState<string>()
  const [restore, setRestore] = useState(false)
  const busy = disabled || !!activity
  const scan = sample ? SAMPLE_UNITY_QUEST_AUDIT : result
  const report = scan && evaluateUnityQuestAudit(scan)
  const files = scan && report ? generateQuestAuditFixBundle(scan, report) : []
  const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))

  useEffect(() => {
    setBackup(undefined)
    setRestore(false)
    if (!root) return
    let active = true
    void listUnityDeployBackups(root).then(ids => {
      if (active) setBackup(current => current ?? ids[0] ?? '')
    }).catch(e => {
      if (active) setError(errorMessage(e, 'バックアップ一覧を取得できませんでした'))
    })
    return () => { active = false }
  }, [root])

  function reset() {
    setError('')
    setPreview(undefined)
    setRestore(false)
  }

  async function run(label: string, action: () => Promise<void>) {
    setActivity(label)
    setError('')
    lock?.(true)
    try { await action() }
    catch (e) { setError(errorMessage(e, label + 'に失敗しました')) }
    finally { setActivity(''); lock?.(false) }
  }

  return <section className="stack min-w-0 border-t pt-4" aria-label="Quest 互換性監査">
    <div className="spread flex-wrap">
      <h3>Quest 互換性監査</h3>
      <button className="min-h-11" aria-pressed={sample} disabled={busy} onClick={() => { reset(); setSample(!sample) }}>
        {sample ? 'サンプル監査を終了' : 'サンプル監査で試す'}
      </button>
    </div>
    {lock && <>
      <button className="min-h-11 whitespace-normal" disabled={!root || busy} onClick={() => root && void run('走査', async () => {
        reset()
        setSample(false)
        setResult(undefined)
        setResult(await scanUnityQuestAudit(root))
      })}>Quest 互換性を詳細スキャン</button>
      {!root && <p className="text-sm text-muted-foreground">スキャンボタンから Unity プロジェクトを選択してください。</p>}
    </>}
    {activity && <p role="status">{activity}中…</p>}
    {scan && report && <>
      <div className="spread flex-wrap" role="status">
        <strong className="num">{sample ? 'サンプル' : 'Quest'} · {report.score} / 100</strong>
        <StatusIndicator tone={report.status === 'critical' ? 'error' : report.status}>{statusLabels[report.status]}</StatusIndicator>
      </div>
      {(scan.truncated || report.hasPartial) && <p className="text-warning">
        <AlertTriangle className="inline size-4 mr-1 align-text-bottom" aria-hidden />
        部分結果です。
        {scan.truncated && '上限超過または読み取りエラーにより未確認の項目があります。'}
        {report.hasPartial && 'サイズ上限を超えた Animator / Prefab の YAML は先頭 512 KiB のみ解析しています。'}
      </p>}
      <p className="num text-sm text-muted-foreground">{scan.entriesScanned.toLocaleString()} 項目を走査 ·
        推定削減量 {(report.estimatedTextureSavingsBytes / 2 ** 20).toFixed(1)} MiB
        <span className="whitespace-nowrap">（解像度と元ファイル容量から概算）</span></p>
      {categories.map(([key, label]) => <details key={key}>
        <summary>{label} ({report.counts[key]} 件)</summary>
        {report.counts[key] === 0 ? <p>指摘なし</p> :
          <ul className="max-h-64 overflow-auto [overflow-wrap:anywhere]">
            {report.findings.filter(f => f.category === key).map(f =>
              <li className="border-b py-2" key={f.relativePath}>{f.relativePath}
                <div className="text-sm text-muted-foreground">{f.detail}</div></li>)}
          </ul>}
      </details>)}
      <p className="text-sm">Unity の VRForge / Quest Audit / Apply Android Texture Overrides で対象を最大 1024 px、
        ASTC 6×6 に設定します。共通設定では非圧縮を圧縮に変更し、ミップマップを有効にします。</p>
      <details><summary>生成した C# を確認</summary>
        <CodeHighlight code={files[0].content} language="csharp" />
      </details>
      <div className="actions">
        <button disabled={busy} onClick={() => void run('パッケージ保存', async () => {
          const pkg = buildUnityPackage(entries, { rootFolder })
          if (await exportUnityPackage('QuestAudit.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
        })}>.unitypackage 保存</button>
        <button disabled={busy} onClick={() => void run('C# 保存', async () => {
          if (await exportTextFile(files[0].filename, files[0].content)) toast('C# を保存しました')
        })}>C# 保存</button>
        <button disabled={busy} onClick={() => void run('レポート保存', async () => {
          if (await exportTextFile(files[1].filename, files[1].content)) toast('レポートを保存しました')
        })}>レポート (.md) 保存</button>
        <button disabled={busy} onClick={() => void run('JSON 保存', async () => {
          if (await exportTextFile(files[2].filename, files[2].content)) toast('JSON を保存しました')
        })}>JSON 保存</button>
        <button disabled={busy} onClick={() => void run('コピー', () => copyCode(files[0].content))}>コピー</button>
        {report.counts.animators > 0 && <button disabled={busy} onClick={() => {
          const link = {
            targetTab: 'calculators' as const,
            presetParams: { panel: 'vrchat-animator-audit' },
            returnLabel: 'Quest 互換性監査',
          }
          app().openDeepLink(link)
        }}>Animator・MA 監査で詳細を見る</button>}
      </div>
      {root && !sample && <>
        <button className="primary min-h-11 whitespace-normal" disabled={busy || !!preview || restore}
          onClick={() => void run('配置内容の確認', async () => {
            const files = buildUnityDeployFiles(entries, rootFolder)
            const plan = await previewUnityDeploy(root, files)
            if (plan.every(p => p.status === 'unchanged')) return toast('すべて配置済みです')
            setPreview({ files, plan })
          })}>Unity へ最適化スクリプトを直接配置</button>
        {preview && <div className="stack [overflow-wrap:anywhere]">
          <strong>配置先を確認 · {root}</strong>
          <ul>{preview.plan.map(p => <li key={p.relativePath}>{planLabels[p.status]} · {p.relativePath}</li>)}</ul>
          <div className="actions">
            <button disabled={busy} onClick={() => setPreview(undefined)}>キャンセル</button>
            <button disabled={busy} onClick={() => void run('配置', async () => {
              setPreview(undefined)
              const applied = await deployUnityAssets(root, preview.files)
              setBackup(applied.backupId)
              toast('Unity に配置しました')
            })}>配置を実行</button>
          </div>
        </div>}
      </>}
    </>}
    {root && !sample && backup && !preview && <>
      <p className="text-sm">このプロジェクトで直前に配置したファイルのみ復元できます（他のツールからの配置を含む）。Unity で適用したインポート設定は戻りません。</p>
      {restore ? <div className="actions">
        <button disabled={busy} onClick={() => setRestore(false)}>キャンセル</button>
        <button disabled={busy} onClick={() => void run('復元', async () => {
          await rollbackUnityDeploy(root, backup)
          setBackup('')
          setRestore(false)
          toast('配置前の状態に戻しました')
        })}>復元を実行</button>
      </div> : <button disabled={busy} onClick={() => setRestore(true)}>直前の配置を元に戻す</button>}
    </>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </section>
}
