import { useCallback, useEffect, useRef, useState } from 'react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { app, fail, headset, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import { cancelProjectScan, pickProjectDirectory, scanLocalProject, type ProjectAuditReport } from '@/lib/tauriBridge'

import { ProjectPatchPanel } from './ProjectPatchPanel'
import { UnityQuestAuditPanel } from './UnityQuestAuditPanel'

const stopReason = { files: 'ファイル数の上限', time: '時間の上限', canceled: 'ユーザーによる中断' }
const sections = [
  ['unityPackages', 'Unity パッケージ'],
  ['unitySettings', 'Unity ステレオ・MSAA・Android XR'],
  ['godotSettings', 'Godot OpenXR・描画設定'],
  ['unrealSettings', 'Unreal レンダリング設定'],
] as const

export function LocalProjectAudit() {
  const [rootPath, setRootPath] = useState<string>()
  const [report, setReport] = useState<ProjectAuditReport>()
  const [activity, setActivity] = useState<'pick' | 'scan' | 'cancel' | 'patch' | 'save' | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState('')
  const [savedId, setSavedId] = useState<string>()
  const [saved, setSaved] = useState(false)
  const [stale, setStale] = useState(false)
  const busy = useRef(false)

  const scan = useCallback(async (droppedPath?: string) => {
    if (busy.current) return
    busy.current = true
    setError('')
    setActivity(droppedPath ? 'scan' : 'pick')
    try {
      const root = droppedPath ?? await pickProjectDirectory()
      if (!root) return
      setRootPath(undefined)
      setReport(undefined)
      setProgress(0)
      setActivity('scan')
      const result = await scanLocalProject(root, setProgress)
      setReport(result)
      setStale(false)
      setRootPath(droppedPath ? undefined : root)
      setSavedId(undefined)
      setSaved(false)
    } catch (error) {
      setError(errorMessage(error, 'プロジェクトを走査できませんでした'))
    } finally {
      busy.current = false
      setActivity(null)
    }
  }, [])

  useEffect(() => {
    let active = true
    const subscription = getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (active && payload.type === 'drop' && payload.paths.length === 1) {
        void scan(payload.paths[0])
      }
    }).catch(fail)
    return () => {
      active = false
      void subscription.then((off) => off?.())
    }
  }, [scan])

  async function saveEvidence() {
    if (!report || busy.current) return
    busy.current = true
    setActivity('save')
    const id = savedId ?? crypto.randomUUID()
    setSavedId(id)
    setError('')
    const engines = report.engines.join(' / ') || '未検出'
    const summary = sections.flatMap(([key, label]) => {
      const entries = Object.entries(report[key] ?? {})
      return entries.length ? [label, ...entries.map(([setting, value]) => setting + ' = ' + value)] : []
    })
    try {
      app().saveBenchmark({
        id, title: 'ローカルプロジェクト監査 / ' + report.projectName,
        createdAt: new Date().toISOString(), category: 'frame-budget', headsetId: headset().id,
        source: 'engine-audit', inputs: { project: report.projectName, engines },
        beforeMetrics: {},
        afterMetrics: {
          '走査ファイル数': report.filesScanned, 'テクスチャ数': report.textureCount,
          '4 MiB 超のテクスチャ数': report.largeTextureCount, 'Blender ファイル数': report.blendFiles,
        },
        notes: [
          '検出エンジン ' + engines,
          report.limit ? '部分結果 (' + stopReason[report.limit] + ')' : '走査完了',
          '読み取れなかった項目 ' + report.skippedEntries,
          ...summary,
          ...report.largeTextures.map(({ relativePath, bytes }) => relativePath + ' (' + (bytes / 2 ** 20).toFixed(1) + ' MiB)'),
        ].join('\n'),
      })
      await app().savePersistence()
      if (app().persistenceError) throw new Error(app().persistenceError ?? undefined)
      setSaved(true)
      toast('Portfolio の証拠として保存しました')
    } catch (error) {
      setError(errorMessage(error, '監査結果を保存できませんでした'))
    } finally {
      busy.current = false
      setActivity(null)
    }
  }

  return (
    <section className="stack border-b pb-4" aria-label="ローカルプロジェクト監査">
      <button className="min-h-11 whitespace-normal" disabled={!!activity} onClick={() => void scan()}>
        ローカルプロジェクトをスキャン
      </button>
      <p className="text-muted-foreground">Unity / Unreal / Godot / Blender</p>
      {(activity === 'scan' || activity === 'cancel') && (
        <div className="row flex-wrap">
          <span role="status" className="num">
            {activity === 'cancel' ? '中断中' : '走査中'} {progress.toLocaleString()} 件
          </span>
          <button disabled={activity === 'cancel'} onClick={() => {
            setActivity('cancel')
            void cancelProjectScan().catch((error: unknown) => {
              if (busy.current) setActivity('scan')
              setError(errorMessage(error, '走査を中断できませんでした'))
            })
          }}>スキャンを中断</button>
        </div>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {report && (
        <div className="stack">
          <h3 className="break-words">{report.projectName}</h3>
          <p role="status">
            {report.engines.join(' / ') || '対応エンジンは検出されませんでした'}
            {' · '}{report.filesScanned.toLocaleString()} ファイル
          </p>
          {report.limit && <p className="text-warning">部分結果 ({stopReason[report.limit]})</p>}
          {report.skippedEntries > 0 && <p className="text-muted-foreground">読み取れなかった項目 {report.skippedEntries} 件</p>}
          <dl className="num">
            <div className="spread"><dt>Blender ファイル</dt><dd>{report.blendFiles}</dd></div>
            <div className="spread"><dt>テクスチャ</dt><dd>{report.textureCount}</dd></div>
            <div className="spread"><dt>4 MiB 超のテクスチャ</dt><dd>{report.largeTextureCount}</dd></div>
          </dl>
          {sections.map(([key, label]) => {
            const entries = Object.entries(report[key] ?? {})
            return entries.length > 0 && (
              <details key={key}>
                <summary>{label}</summary>
                <dl className="break-words">
                  {entries.map(([setting, value]) => (
                    <div key={setting}><dt className="text-muted-foreground">{setting}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
              </details>
            )
          })}
          {report.largeTextures.length > 0 && (
            <details>
              <summary>大きいテクスチャ (上位 {report.largeTextures.length} 件)</summary>
              <ul className="break-words">
                {report.largeTextures.map(({ relativePath, bytes }) => (
                  <li key={relativePath}>{relativePath} ({(bytes / 2 ** 20).toFixed(1)} MiB)</li>
                ))}
              </ul>
            </details>
          )}
          {rootPath ? <ProjectPatchPanel root={rootPath} report={report} disabled={!!activity}
            lock={value => {
              busy.current = value
              setActivity(value ? 'patch' : null)
            }}
            refresh={async () => {
              setSaved(false)
              setSavedId(undefined)
              setError('')
              try {
                setReport(await scanLocalProject(rootPath))
                setStale(false)
              } catch (e) {
                setStale(true)
                setError(errorMessage(e, '変更後の監査に失敗しました。再スキャンしてください。'))
              }
            }} /> : <p className="text-muted-foreground">設定を変更するには、スキャンボタンからフォルダを選択してください。</p>}
          <button disabled={!!activity || saved || stale} onClick={() => void saveEvidence()}>
            {stale ? '再スキャンが必要です' : saved ? '証拠を保存済み' : activity === 'save' ? '保存中' : 'Portfolio の証拠として保存'}
          </button>
        </div>
      )}
      <UnityQuestAuditPanel key={rootPath} root={rootPath} disabled={!!activity} lock={value => {
        busy.current = value
        setActivity(value ? 'patch' : null)
      }} />
    </section>
  )
}
