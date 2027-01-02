import { MODEL_AUDIT_CATEGORY, workspaceName } from '@/data/catalog'
import { importScreenshot, sceneNames, snapshotTitle } from '@/core/snapshots'
import { errorMessage, formatTimestamp } from '@/core/display'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Bot, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/useAppStore'
import { artifact, hub, app, digits } from '@/components/ui/common'
import { InlineError } from '@/components/ui/InlineError'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import {
  buildStandalonePortfolioHtml,
  isExportIncluded,
  selectExportArtifacts,
  portfolioThemes,
  type PortfolioTheme,
  type PortfolioArtifact,
  type PortfolioInput,
} from '@/core/portfolioBuilder'
import { calculateReadiness } from '@/core/readiness'
import { exportPortfolio } from './exportPortfolio'
import { orderedShots, preflightArtifact } from '@/core/portfolioEvidence'
import { benchmarkSourceLabels } from '@/core/benchmarks'
import { copySampleArtifact, getSampleTemplate, PORTFOLIO_TEMPLATES, type PortfolioTemplate, SAMPLE_ARTIFACTS } from '@/data/samplePortfolio'
import { collectPortfolioExportAttachments, resolvePortfolioAttachments } from './portfolioAttachments'
import { CompareImages, FrameTimeEvidence, MetricDeltaSummary } from './CaseEvidence'
import { InterviewQaPanel } from './InterviewQaPanel'
import { PortfolioMatrixPanel } from './PortfolioMatrixPanel'

const templateLabelLines: Partial<Record<string, readonly [string, string]>> = {
  'mr-playspace': ['MR パススルー', 'プレイエリア安全設計'],
  'hand-tracking': ['OpenXR 26 関節', 'ハンドトラッキング誤検出低減'],
  'texture-budget': ['Quest 向け ASTC 圧縮', 'VRAM 最適化パイプライン'],
  'xr-ci': ['XR パフォーマンス回帰 CI', 'クラッシュ解析運用'],
  'vrchat-avatar-opt': ['VRChat アバター', 'PhysBone 最適化'],
  'vrchat-world-render': ['VRChat ワールド描画', 'ライティング最適化'],
  'vrchat-udon-audio': ['VRChat Udon 同期', '空間オーディオ最適化'],
  'vrchat-memory-preflight': ['VRChat メモリ・DL 容量', '公開プリフライト'],
}

const profileFields = {
  name: '氏名 / ハンドル',
  targetRole: '志望職種',
  focus: '希望領域',
  bio: '自己 PR',
  githubUrl: 'GitHub URL',
  xUrl: 'X URL',
  zennUrl: 'Zenn URL',
  setupSteps: '起動手順',
  knownLimitations: '既知の制約',
}
const metadata = {
  title: 'タイトル',
  category: 'カテゴリ',
  targetHeadset: '対象機種',
  summary: '概要',
  designIntent: '設計意図',
  selfMadeScope: '自作範囲',
  externalAssets: '外部アセット',
  demoVideoUrl: 'デモ動画 URL',
  language: '言語',
  code: 'コード',
}
const star = { starProblem: '課題', starApproach: 'アプローチ', starResult: '数値結果', starLearning: '学び' }
const formats = ['スタンドアロン HTML', 'GitHub バンドル', 'STAR Markdown']
function Preview({ input }: { input: PortfolioInput }) {
  const previewFrame = useRef<HTMLIFrameElement>(null)
  // Focus inside a sandboxed browsing context does not match :focus-visible on its host.
  useEffect(() => {
    const mark = () => {
      const frame = previewFrame.current
      frame?.classList.toggle('frame-focus', document.activeElement === frame)
    }
    window.addEventListener('blur', mark)
    window.addEventListener('focus', mark)
    document.addEventListener('focusin', mark)
    return () => {
      window.removeEventListener('blur', mark)
      window.removeEventListener('focus', mark)
      document.removeEventListener('focusin', mark)
    }
  }, [])
  const [print, toggle] = useState(false),
    [html, set] = useState(''),
    [loading, busy] = useState(true),
    [frameReady, setFrameReady] = useState(false)
  useEffect(() => {
    busy(true)
    setFrameReady(false)
    const timer = setTimeout(() => {
      const doc = buildStandalonePortfolioHtml(input, { preview: true })
      set(print ? doc.replace('@media print', '@media all') : doc)
      busy(false)
    }, 300)
    return () => clearTimeout(timer)
  }, [input, print])
  return (
    <>
      <div className="spread px-3 py-2">
        <h2>プレビュー</h2>
        <div className="segmented" role="group" aria-label="プレビュー形式">
          <button aria-pressed={!print} onClick={() => toggle(false)}>
            画面
          </button>
          <button aria-pressed={print} onClick={() => toggle(true)}>
            印刷
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 bg-surface-0">
        {!frameReady && (
          <div className="absolute inset-0 grid place-items-center p-3 text-sm text-muted-foreground" role="status">
            プレビューを生成しています…
          </div>
        )}
        {!loading && html && (
          <iframe ref={previewFrame} sandbox="" title="提出プレビュー"
            className={`w-full bg-surface-0 ${frameReady ? '' : 'invisible'}`}
            srcDoc={html} onLoad={() => setFrameReady(true)} />
        )}
      </div>
    </>
  )
}
function Metrics({ item }: { item: PortfolioArtifact }) {
  const [name, set] = useState('')
  const keys = Array.from(
    new Set([...(item.metricLabels ?? []), ...Object.keys(item.beforeMetrics ?? {}), ...Object.keys(item.afterMetrics ?? {})]),
  )
  return (
    <div className="stack pb-4">
      <div className="row">
        <input aria-label="指標名" placeholder="指標名" value={name} onChange={(e) => set(e.target.value)} />
        <button
          disabled={!name.trim() || keys.includes(name.trim())}
          onClick={() => {
            app().saveArtifact({
              ...item,
              beforeMetrics: { ...item.beforeMetrics, [name.trim()]: 0 },
              afterMetrics: { ...item.afterMetrics, [name.trim()]: 0 },
            })
            set('')
          }}
        >
          <Plus />
          指標
        </button>
      </div>
      {keys.map((k) => (
        <div key={k}>
          <div className="spread">
            <span className="num break-all">{k}</span>
            <button
              aria-label={k + ' を削除'}
              onClick={() => {
                const beforeMetrics = { ...item.beforeMetrics },
                  afterMetrics = { ...item.afterMetrics }
                delete beforeMetrics[k]
                delete afterMetrics[k]
                app().saveArtifact({ ...item, beforeMetrics, afterMetrics, metricLabels: item.metricLabels?.filter((label) => label !== k) })
              }}
            >
              <X />
            </button>
          </div>
          <div className="row">
            {(['beforeMetrics', 'afterMetrics'] as const).map((field, i) => (
              <label className="field flex-1" key={field}>
                {i ? 'After' : 'Before'}
                <input
                  className="num"
                  type="number"
                  step="any"
                  defaultValue={item[field]?.[k]}
                  onChange={(e) => {
                    const next = { ...item[field] }
                    if (e.target.value === '') delete next[k]
                    else if (Number.isFinite(e.target.valueAsNumber)) next[k] = e.target.valueAsNumber
                    app().saveArtifact({ ...item, [field]: next })
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
function Editor({ item, problem, theme }: {
  item: PortfolioArtifact
  problem: React.Ref<HTMLTextAreaElement>
  theme: PortfolioTheme
}) {
  const savedSnapshots = useAppStore((s) => s.snapshots),
    savedBenchmarks = useAppStore((s) => s.benchmarks),
    saveArtifact = useAppStore((s) => s.saveArtifact)
  const sample = getSampleTemplate(item)
  const template = PORTFOLIO_TEMPLATES.find(({ id }) => id === item.portfolioTemplateId)
  const { snapshots, benchmarks, sampleSnapshots } = resolvePortfolioAttachments(item, { snapshots: savedSnapshots, benchmarks: savedBenchmarks })
  const [removeImage, setRemoveImage] = useState<string>()
  const fileInput = useRef<HTMLInputElement>(null)
  const [before, after] = orderedShots(item, snapshots).filter((shot) => shot.pngBase64)
  function swapImages() {
    const snapshotIds = item.snapshotIds.map((id) => id === before.id ? after.id : id === after.id ? before.id : id)
    saveArtifact({ ...item, snapshotIds })
  }
  async function addImage(file: File) {
    try {
      const shot = await importScreenshot(file)
      const latest = app().artifacts.find((a) => a.id === item.id)
      if (!latest) return
      app().saveSnapshot(shot)
      saveArtifact({ ...latest, snapshotIds: [...(latest.snapshotIds ?? []), shot.id] })
    } catch (error) {
      app().pushToast({ level: 'error', message: errorMessage(error, '画像を読み込めませんでした') })
    }
  }
  const fields = (schema: typeof metadata | typeof star) => (
    <div className="stack pb-4">
      {Object.entries(schema).map(([k, label]) => {
        const key = k as keyof typeof metadata | keyof typeof star
        const props = {
          value: item[key],
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            saveArtifact({ ...item, [key]: e.target.value }),
        }
        return (
          <label key={k} className="field">
            {label}
            {k in star ||
            ['code', 'summary', 'designIntent', 'selfMadeScope', 'externalAssets'].includes(k) ? (
              <textarea ref={k === 'starProblem' ? problem : undefined} rows={k === 'code' ? 6 : 3} className="num" {...props} />
            ) : (
              <input className="num" {...props} />
            )}
          </label>
        )
      })}
    </div>
  )
  function attach(key: 'snapshotIds' | 'benchmarkIds', id: string) {
    const ids = item[key] ?? []
    return (
      <input
        type="checkbox"
        checked={ids.includes(id)}
        onChange={() =>
          saveArtifact({ ...item, [key]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id] })
        }
      />
    )
  }
  return (
    <>
      <details open={app().deepLinkPayload?.presetParams.panel === 'artifacts' || item.title === '新規作品'}>
        <summary>作品情報</summary>
        {fields(metadata)}
      </details>
      {template && <details open>
        <summary>タグと再現手順</summary>
        <div className="stack py-3">
          <label className="field">
            技術タグ（カンマ区切り）
            <input defaultValue={item.tags?.join(', ')} onChange={(e) =>
              saveArtifact({ ...item, tags: e.target.value.split(/[,、，]/).map(tag => tag.trim()).filter(Boolean) })} />
          </label>
          <label className="field">
            再現手順（1 行に 1 手順）
            <textarea rows={5} defaultValue={item.reproduction?.join('\n')} onChange={(e) =>
              saveArtifact({ ...item, reproduction: e.target.value.split('\n').map(step => step.trim()).filter(Boolean) })} />
          </label>
          {template.tools.map((link) => (
            <button key={link.targetTab} className="link self-start" onClick={() => app().openDeepLink(link)}>
              {workspaceName(link.targetTab)} を開く
            </button>
          ))}
        </div>
      </details>}
      {sample && !!item.reproduction?.length && <details open>
        <summary>サンプルの再現条件</summary>
        <div className="reading stack py-3">
          <p>{(item.tags ?? sample.tags).join(' / ')}</p>
          <ol className="list-decimal ps-6">
            {item.reproduction.map((step, index) => <li className="text-[16px] leading-[1.8]" key={index}>{step}</li>)}
          </ol>
          <button className="link self-start" onClick={() => app().openDeepLink(sample.labLink)}>3D Lab で関連実験を開く</button>
        </div>
      </details>}
      <details open>
        <summary>STAR</summary>
        {fields(star)}
        <button
          className="mb-3"
          onClick={() =>
            hub(
              [
                'STAR の記述を事実に基づきブラッシュアップしてください。',
                item.title,
                ...Object.keys(star).map((k) => item[k as keyof typeof star]),
              ].join('\n'),
            )
          }
        >
          <Bot />
          STAR をブラッシュアップ
        </button>
      </details>
      <details open={!!template}>
        <summary>Before / After</summary>
        <Metrics item={item} />
        <FrameTimeEvidence before={item.beforeMetrics} after={item.afterMetrics} />
        <MetricDeltaSummary before={item.beforeMetrics} after={item.afterMetrics} />
        {benchmarks.filter((benchmark) => item.benchmarkIds.includes(benchmark.id)).map((benchmark) =>
          <FrameTimeEvidence key={benchmark.id} before={benchmark.beforeMetrics} after={benchmark.afterMetrics} />)}
      </details>
      <details>
        <summary>面接 Q&A・技術解説</summary>
        <InterviewQaPanel artifact={item} theme={theme} benchmarks={benchmarks} />
      </details>
      <details open>
        <summary>添付資料</summary>
        <div className="stack">
          <input
            hidden
            ref={fileInput}
            type="file"
            accept="image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void addImage(file)
            }}
          />
          <button onClick={() => fileInput.current?.click()}>スクリーンショットを追加 (PNG / WebP)</button>
          {removeImage && (
            <ConfirmDialog
              title="この画像をすべての作品から削除しますか？"
              actionLabel="画像を削除"
              close={() => setRemoveImage(undefined)}
              confirm={() => {
                app().removeSnapshot(removeImage)
                setRemoveImage(undefined)
              }}
            />
          )}
          {before && after && <CompareImages before={before} after={after} swap={swapImages} />}
          {snapshots.map((a) => (
            <div key={a.id} className="border rounded-[8px] stack p-3">
              <label>
                {attach('snapshotIds', a.id)}
                {a.pngBase64 && <img className="w-24" alt={a.alt} src={a.pngBase64} />}
                <span className="num break-words">{snapshotTitle(a)}</span>
              </label>
              {a.sceneId === 'external' && !sampleSnapshots.includes(a) && (
                <button className="destructive" onClick={() => setRemoveImage(a.id)}>
                  画像を削除
                </button>
              )}
              {sceneNames.has(a.sceneId) && (a.sceneId !== MODEL_AUDIT_CATEGORY || a.params.sampleAvatar === true) && (
                <button
                  onClick={() =>
                    app().openDeepLink({
                      targetTab: 'lab',
                      presetParams: { ...a.params, sceneId: a.sceneId, headsetId: a.headsetId },
                    })
                  }
                >
                  3D Lab で条件復元
                </button>
              )}
            </div>
          ))}
          {benchmarks.map((a) => (
            <label key={a.id}>
              {attach('benchmarkIds', a.id)}
              <span>
                {digits(a.title)} / {a.source ? benchmarkSourceLabels[a.source] : '計測元未記録'} <small className="num">{formatTimestamp(a.createdAt)}</small>
                {a.source === 'model-audit' && item.benchmarkIds.includes(a.id) && <small className="block">{a.notes}</small>}
              </span>
            </label>
          ))}
          {!snapshots.some((a) => sceneNames.has(a.sceneId)) && (
            <button onClick={() => app().setActiveTab('lab')}>
              3D Lab で撮影
            </button>
          )}
          {!benchmarks.length && (
            <button onClick={() => app().setActiveTab('calculators')}>ベンチマークを作成</button>
          )}
        </div>
      </details>
    </>
  )
}
export function artifactFromTemplate(template: PortfolioTemplate) {
  const { id, title, metrics, tools: _tools, ...fields } = template
  return artifact(title, { ...structuredClone(fields), portfolioTemplateId: id, metricLabels: [...metrics] })
}

export default function PortfolioView() {
  const s = useAppStore(
      useShallow((state) => ({
        artifacts: state.artifacts,
        profile: state.profile,
        snapshots: state.snapshots,
        benchmarks: state.benchmarks,
        completedLessonIds: state.completedLessonIds,
        quizAnswers: state.quizAnswers,
        drillAnswers: state.drillAnswers,
        deepLinkPayload: state.deepLinkPayload,
        exportSelection: state.exportSelection,
        setActiveTab: state.setActiveTab,
        saveArtifact: state.saveArtifact,
        removeArtifact: state.removeArtifact,
        moveArtifact: state.moveArtifact,
        setProfile: state.setProfile,
        pushToast: state.pushToast,
        setExportIncluded: state.setExportIncluded,
      })),
    ),
    p = s.deepLinkPayload?.presetParams
  const requested = p?.format === 'github' ? 1 : p?.format === 'markdown' ? 2 : 0
  const exportButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (p?.action === 'export') exportButton.current?.focus()
  }, [])
  const [id, select] = useState(typeof p?.artifactId === 'string' ? p.artifactId : s.artifacts.find((a) => !a.isSample)?.id ?? ''),
    [preview, show] = useState(false),
    [theme, setTheme] = useState<PortfolioTheme>('client'),
    [profile, expand] = useState(p?.panel === 'profile' || !s.artifacts.length),
    [invalid, setInvalid] = useState(false),
    [deleting, confirm] = useState(false),
    [rank, announce] = useState(''),
    [busy, setBusy] = useState(-1),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0)
  const name = useRef<HTMLInputElement>(null)
  const item = s.artifacts.find((a) => a.id === id) ?? s.artifacts[0],
    idx = s.artifacts.indexOf(item)
  const presentSamples = new Set(s.artifacts.map((work) => getSampleTemplate(work)?.id))
  const missingSamples = SAMPLE_ARTIFACTS.filter((sample) => !presentSamples.has(sample.id))

  useEffect(() => {
    if (item) useAppStore.getState().remember({ artifactId: item.id })
  }, [item?.id])
  const included = selectExportArtifacts(s.artifacts, s.exportSelection).length
  const input = useMemo(() => {
    const artifacts = selectExportArtifacts(s.artifacts, s.exportSelection)
    return {
      profile: s.profile,
      theme,
      ...collectPortfolioExportAttachments(artifacts, s),
      skills: calculateReadiness(s).skills,
    }
  }, [s.artifacts, s.exportSelection, s.profile, s.snapshots, s.benchmarks, s.completedLessonIds, s.quizAnswers, s.drillAnswers, theme])
  const preflight = input.artifacts.flatMap((artifact) => preflightArtifact(artifact, input.benchmarks)
    .map((warning) => ({ id: artifact.id, title: artifact.title, warning })))
  async function output(i: number) {
    setError('')
    if (!s.profile.name.trim()) {
      show(false)
      expand(true)
      setInvalid(true)
      requestAnimationFrame(() => name.current?.focus())
      return
    }
    setBusy(i)
    try {
      const path = await exportPortfolio(i, input)
      if (path) s.pushToast({ level: 'success', message: path, copy: path })
    } catch (e) {
      setRetry(i)
      setError(
        ['index.html', 'GitHub 出力フォルダ / ZIP', 'STAR.md'][i] +
          ' の書き出しに失敗しました（' +
          errorMessage(e, '出力先を確認してください').slice(0, -1) +
          '）。',
      )
    } finally {
      setBusy(-1)
    }
  }
  function move(i: number, delta: 1 | -1) {
    if (!s.artifacts[i + delta]) return
    s.moveArtifact(s.artifacts[i].id, delta)
    announce(s.artifacts[i].title + ' ' + (i + delta + 1) + ' 位')
  }
  const focusDraft = useRef(false)
  const problem = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (focusDraft.current) problem.current?.focus()
    focusDraft.current = false
  }, [item?.id])
  function createWork(work: PortfolioArtifact) {
    focusDraft.current = !!work.portfolioTemplateId
    s.saveArtifact(work)
    select(work.id)
    show(false)
    expand(false)
    setMeta((m) => m + 1)
  }
  const [meta, setMeta] = useState(0)
  return (
    <>
      <div className="spread flex-wrap">
        <span role="status" className={included ? 'text-muted-foreground' : 'text-warning'}>
          {included
            ? digits(`提出対象 ${included} / ${s.artifacts.length} 件`)
            : '出力する作品を 1 件以上選んでください'}
        </span>
        <div className="actions flex-wrap">
          <label className="row">出力テーマ<select value={theme} onChange={(e) => setTheme(e.target.value as PortfolioTheme)}>
            {Object.entries(portfolioThemes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select></label>
          <div className="compact row" role="group" aria-label="表示切替">
            <button aria-pressed={!preview} onClick={() => show(false)}>
              編集
            </button>
            <button aria-pressed={preview} onClick={() => show(true)}>
              プレビュー
            </button>
          </div>
          {formats.map((f, i) => (
            <button
              ref={i === requested ? exportButton : undefined}
              className={i === requested ? 'primary' : ''}
              key={f}
              disabled={busy >= 0 || !included}
              onClick={() => output(i)}
            >
              {busy === i ? '書き出し中' : f}
            </button>
          ))}
        </div>
      </div>
      {error && <InlineError message={error} retry={() => output(retry)} />}
      <details className="panel portfolio-preflight">
        <summary><span className="row">提出前プリフライト {preflight.length > 0 && <><TriangleAlert className="text-warning" /> {preflight.length} 件の警告</>}</span></summary>
        {!included ? <p>提出対象の作品を選択してください。</p> : preflight.length > 0
          ? <ul>{preflight.map(({ id, title, warning }) => <li key={id + warning}>
            <button onClick={() => { select(id); show(false) }}>{title}</button> {warning}
          </li>)}</ul>
          : <p className="text-success">選択した全作品が点検項目を満たしています。</p>}
      </details>
      <details className="panel">
        <summary>複数作品の横断比較マトリクス</summary>
        <div className="p-3">
          <PortfolioMatrixPanel
            artifacts={s.artifacts}
            snapshots={s.snapshots}
            benchmarks={s.benchmarks}
            activeArtifactId={item?.id}
            onSelectArtifact={(nextId) => {
              select(nextId)
              show(false)
              expand(false)
            }}
          />
        </div>
      </details>
      <div className="portfolio-layout flex gap-3 flex-1 min-h-0">
        <aside className="panel column w-[260px] shrink-0">
          <div className="spread px-3 py-2">
            <h2>マイ作品</h2>
            <button onClick={() => createWork(artifact('新規作品', {
              category: typeof p?.category === 'string' ? p.category : 'XR',
            }))}>
              <Plus />
              新規追加
            </button>
          </div>
          <div className="scroll p-1">
            <details className="border-y px-1">
              <summary className="min-h-11 text-xs leading-6">テンプレートから新規作成（{PORTFOLIO_TEMPLATES.length} 種）</summary>
              <div role="group" aria-label="テンプレートから新規作成" className="grid gap-2 pb-2">
                {PORTFOLIO_TEMPLATES.map((template) => (
                  <button key={template.id} className="portfolio-template" title={template.title} aria-label={template.title}
                    onClick={() => createWork(artifactFromTemplate(template))}>
                    <Plus className="shrink-0 text-accent" aria-hidden="true" />
                    <span className="min-w-0 whitespace-normal wrap-anywhere">
                      {(templateLabelLines[template.id] ?? [template.title]).map(line => (
                        <span key={line} className="block">{line}</span>
                      ))}
                    </span>
                  </button>
                ))}
              </div>
            </details>
            {s.artifacts.map((a, i) => (
              <div key={a.id} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  className="ml-2"
                  aria-label={(a.title || '無題') + ' を提出に含める'}
                  title="提出に含める"
                  checked={isExportIncluded(a, s.exportSelection)}
                  onChange={(e) => s.setExportIncluded(a.id, e.target.checked)}
                />
                <button
                  aria-current={a === item}
                  className="list !flex-col !items-start"
                  onClick={() => {
                    select(a.id)
                    show(false)
                    expand(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.altKey && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
                      e.preventDefault()
                      move(i, e.key === 'ArrowUp' ? -1 : 1)
                    }
                  }}
                >
                  {a.isSample && <small className="border px-2 rounded-[4px]">サンプル</small>}
                  <span>{digits(a.title || '無題')}</span>
                </button>
              </div>
            ))}
            {missingSamples.length > 0 && (
              <details className="border-t px-2 py-1">
                <summary>職種別の完成見本</summary>
                {missingSamples.map((sample) => (
                  <button className="list" key={sample.id} onClick={() => {
                    const current = app().artifacts
                    const existing = current.find((work) => getSampleTemplate(work)?.id === sample.id)
                    const work = existing ?? copySampleArtifact(sample, current)
                    if (!existing) s.saveArtifact(work)
                    select(work.id)
                    show(false)
                  }}>{sample.title}</button>
                ))}
              </details>
            )}
            {!s.artifacts.some((a) => !a.isSample) && (
              <div className="border-t p-2">
                <p className="mb-1.5 px-1 text-[12px] text-muted-foreground">根拠を取り込む</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    ['lab', '3D Lab', '3D Lab で撮影する'],
                    ['calculators', '計算', 'Calculators で計測する'],
                    ['studio', 'Studio', 'Tool Studio でコードを作成する'],
                  ] as const).map(([tab, label, action]) => (
                    <button className="px-1" key={tab} aria-label={action} title={action} onClick={() => s.setActiveTab(tab)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <span aria-live="polite" className="sr-only">
            {rank}
          </span>
          {item && (
            <div className="footer row">
              <button aria-label="上へ" disabled={idx === 0} onClick={() => move(idx, -1)}>
                <ArrowUp />
              </button>
              <button
                aria-label="下へ"
                disabled={idx === s.artifacts.length - 1}
                onClick={() => move(idx, 1)}
              >
                <ArrowDown />
              </button>
              <button className="destructive ml-auto" onClick={() => confirm(true)}>
                <Trash2 />
                削除
              </button>
            </div>
          )}
        </aside>
        <section className={'panel scroll pad ' + (preview ? 'wide' : '')}>
          <details open={profile} onToggle={(e) => expand(e.currentTarget.open)}>
            <summary>プロフィール設定</summary>
            <div className="stack pb-4">
              {Object.entries(profileFields).map(([k, label]) => {
                const props = {
                  value: s.profile[k as keyof typeof profileFields],
                  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                    s.setProfile({ [k]: e.target.value })
                    if (k === 'name') setInvalid(false)
                  },
                }
                return (
                  <label key={k} className="field">
                    {label}
                    {['bio', 'setupSteps', 'knownLimitations'].includes(k) ? (
                      <textarea className="num" {...props} />
                    ) : (
                      <input
                        className="num"
                        ref={k === 'name' ? name : undefined}
                        aria-invalid={k === 'name' && invalid}
                        {...props}
                      />
                    )}
                    {k === 'name' && invalid && (
                      <span role="alert" className="text-destructive">
                        氏名を入力してください
                      </span>
                    )}
                  </label>
                )
              })}
            </div>
          </details>
          {item && <Editor key={item.id + meta} item={item} problem={problem} theme={theme} />}
        </section>
        <section className={'panel column flex-1 ' + (!preview ? 'wide' : '')}>
          <Preview input={input} />
        </section>
      </div>
      {deleting && (
        <ConfirmDialog
          title={'「' + item.title + '」を削除しますか？'}
          actionLabel="作品を削除"
          close={() => confirm(false)}
          confirm={() => {
            s.removeArtifact(item.id)
            confirm(false)
          }}
        />
      )}
    </>
  )
}
