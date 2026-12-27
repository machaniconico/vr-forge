import { useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  AUDIOLINK_LIMITS, AUDIOLINK_PRESETS, AUDIOLINK_STATUS_LABELS, AUDIOLINK_TARGET_LABELS,
  evaluateAudioLinkBudget, generateAudioLinkBudgetBundle, normalizeAudioLinkBudgetInput,
  type AudioLinkBudgetInput, type AudioLinkBudgetReport, type AudioLinkConfig,
  type AudioLinkFallbackOptions, type AudioLinkTarget, type PostProcessConfig,
} from '@/core/vrchatAudioLinkBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const actions = ['.unitypackage 保存', 'Unity Editor C# 保存', 'Markdown 保存', 'コピー'] as const

const displayNumber = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '')
}

function AudioLinkExport({ input, report }: { input: AudioLinkBudgetInput; report: AudioLinkBudgetReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generateAudioLinkBudgetBundle(report)
  const file = files[preview]

  async function run(action: typeof actions[number]) {
    setBusy(action)
    try {
      if (action === 'コピー') return await copyCode(file.content)
      if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(input.worldName, 'WorldAudioLink')
        const rootFolder = 'Assets/VRForge/AudioLink/' + stem
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder })
        if (await exportUnityPackage(stem + '_AudioLink.unitypackage', pkg.bytes)) {
          toast('Unity パッケージを保存しました')
        }
      } else {
        const selected = files[action === 'Unity Editor C# 保存' ? 0 : 1]
        if (await exportTextFile(selected.filename, selected.content)) {
          toast(selected.filename + ' を保存しました')
        }
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <p className="text-sm text-muted-foreground">
      AudioLink とポストプロセスの監査スクリプト、Before / After レポート、JSON を書き出します。
      Unity の Edit モードで選択するか、未選択ならアクティブシーンのルートを監査します。
    </p>
    <label className="field">プレビュー・コピー対象
      <select value={preview} onChange={e => setPreview(e.target.selectedIndex)}>
        {files.map((f, i) => <option key={f.filename} value={i}>{f.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {actions.map((action, i) => <button key={action} type="button" className={i === 0 ? 'primary' : ''} disabled={!!busy}
        onClick={() => void run(action)}>
        {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
        {busy === action ? action + '中' : action}
      </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

export function AudioLinkPostProcessPanel() {
  const [input, setInput] = useState<AudioLinkBudgetInput>(() => normalizeAudioLinkBudgetInput(AUDIOLINK_PRESETS[0]))
  const [preset, setPreset] = useState(AUDIOLINK_PRESETS[0].id)
  const normalized = normalizeAudioLinkBudgetInput(input)
  const report = evaluateAudioLinkBudget(normalized)

  function update(patch: Partial<AudioLinkBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, ...patch }))
  }
  function updateAudio(patch: Partial<AudioLinkConfig>) {
    setPreset('')
    setInput(current => ({ ...current, audioLink: { ...current.audioLink, ...patch } }))
  }
  function updatePost(patch: Partial<PostProcessConfig>) {
    setPreset('')
    setInput(current => ({ ...current, postProcess: { ...current.postProcess, ...patch } }))
  }
  function updateFallback(patch: Partial<AudioLinkFallbackOptions>) {
    setPreset('')
    setInput(current => ({ ...current, fallback: { ...current.fallback, ...patch } }))
  }

  const audio = normalized.audioLink
  const post = normalized.postProcess
  const fallback = normalized.fallback
  const heavyEffects = post.ambientOcclusion || post.depthOfField || post.motionBlur
  const coveragePercent = Math.round(audio.screenCoverageRatio * 100)
  const pivot = normalized.target === 'quest' ? 'quest' : 'pc'
  const metrics = report.metrics
  const summary = [
    { title: '追加 GPU 削減', item: report.reductions.gpuMs, unit: 'ms' },
    { title: '追加 VRAM 削減', item: report.reductions.vramMb, unit: 'MB' },
  ]

  function numberField(
    key: 'reactiveMaterials' | 'audioReactiveParticles', label: string, disabled: boolean,
  ) {
    const [min, max] = AUDIOLINK_LIMITS[key]
    return <label className="field min-w-0">{label}
      <input className="num" type="number" min={min} max={max} step={1} disabled={disabled}
        value={Number.isFinite(audio[key]) ? audio[key] : ''}
        onChange={e => updateAudio({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (audio[key] !== normalized.audioLink[key]) updateAudio({ [key]: normalized.audioLink[key] }) }} />
    </label>
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0">
      <div className="stack">
        <h2>AudioLink・ポストプロセス設定</h2>
        <label className="field">プリセット
          <select value={preset} onChange={e => {
            const selected = AUDIOLINK_PRESETS.find(p => p.id === e.target.value)
            if (selected) {
              setInput(normalizeAudioLinkBudgetInput(selected))
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {AUDIOLINK_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">ワールド名
          <input value={input.worldName} placeholder="WorldAudioLink" onChange={e => update({ worldName: e.target.value })} />
        </label>
        <label className="field">ターゲット
          <select value={normalized.target} onChange={e => update({ target: e.target.value === 'pc' ? 'pc' : 'quest' })}>
            {(['pc', 'quest'] as AudioLinkTarget[]).map(target =>
              <option key={target} value={target}>{AUDIOLINK_TARGET_LABELS[target]}</option>)}
          </select>
        </label>

        <h3 className="border-t pt-3">AudioLink</h3>
        <label className="row"><input type="checkbox" checked={audio.enabled}
          onChange={e => updateAudio({ enabled: e.target.checked })} />AudioLink を有効化</label>
        <div className="grid grid-cols-2 gap-2">
          {numberField('reactiveMaterials', '対応マテリアル数', !audio.enabled)}
          {numberField('audioReactiveParticles', 'リアクティブパーティクル数', !audio.enabled)}
        </div>
        <label className="field">
          <span className="spread">画面占有率
            <span className="num tabular-nums">{coveragePercent}%</span></span>
          <input type="range" min={0} max={100} step={5} value={coveragePercent} disabled={!audio.enabled}
            aria-label="画面占有率" aria-valuetext={coveragePercent + '%'}
            onChange={e => updateAudio({ screenCoverageRatio: e.target.valueAsNumber / 100 })} />
        </label>
        <label className="row"><input type="checkbox" checked={audio.themeColorsEnabled} disabled={!audio.enabled}
          onChange={e => updateAudio({ themeColorsEnabled: e.target.checked })} />Theme Colors を有効化</label>
        <label className="row"><input type="checkbox" checked={audio.chronoTensityEnabled} disabled={!audio.enabled}
          onChange={e => updateAudio({ chronoTensityEnabled: e.target.checked })} />ChronoTensity を有効化</label>

        <h3 className="border-t pt-3">ポストプロセス</h3>
        <label className="row"><input type="checkbox" checked={post.bloom}
          onChange={e => updatePost({ bloom: e.target.checked })} />Bloom</label>
        <label className="row"><input type="checkbox" checked={post.bloom && post.bloomHighQuality} disabled={!post.bloom}
          onChange={e => updatePost({ bloomHighQuality: e.target.checked })} />Bloom 高品質（HQ）</label>
        <label className="row"><input type="checkbox" checked={post.colorGrading}
          onChange={e => updatePost({ colorGrading: e.target.checked })} />Color Grading</label>
        <label className="row"><input type="checkbox" checked={post.ambientOcclusion}
          onChange={e => updatePost({ ambientOcclusion: e.target.checked })} />Ambient Occlusion（VR 高負荷）</label>
        <label className="row"><input type="checkbox" checked={post.depthOfField}
          onChange={e => updatePost({ depthOfField: e.target.checked })} />Depth of Field（VR 酔い・高負荷）</label>
        <label className="row"><input type="checkbox" checked={post.motionBlur}
          onChange={e => updatePost({ motionBlur: e.target.checked })} />Motion Blur（VR 非推奨）</label>
        <label className="field">
          <span className="spread">リアルタイム影付きライト
            <span className="num tabular-nums">{post.realtimeShadowLights} 灯</span></span>
          <input type="range" min={AUDIOLINK_LIMITS.realtimeShadowLights[0]} max={16} step={1}
            value={post.realtimeShadowLights} aria-label="リアルタイム影付きライト"
            aria-valuetext={post.realtimeShadowLights + ' 灯'}
            onChange={e => updatePost({ realtimeShadowLights: e.target.valueAsNumber })} />
        </label>

        <h3 className="border-t pt-3">Quest フォールバック・最適化レバー</h3>
        <label className="row"><input type="checkbox" checked={fallback.stripPostProcessOnQuest}
          disabled={pivot !== 'quest'}
          onChange={e => updateFallback({ stripPostProcessOnQuest: e.target.checked })} />
          Quest 時に Post-Processing を無効化（Baked / Emission 代替）</label>
        <label className="row"><input type="checkbox" checked={fallback.useHalfRateAudioLink}
          disabled={!audio.enabled}
          onChange={e => updateFallback({ useHalfRateAudioLink: e.target.checked })} />
          AudioLink を Half Rate に間引き</label>
        <label className="row"><input type="checkbox" checked={fallback.disableHeavyVrEffects}
          disabled={!heavyEffects}
          onChange={e => updateFallback({ disableHeavyVrEffects: e.target.checked })} />
          AO / DoF / Motion Blur を無効化</label>
        <label className="row"><input type="checkbox" checked={fallback.downgradeBloomQuality}
          disabled={!(post.bloom && post.bloomHighQuality)}
          onChange={e => updateFallback({ downgradeBloomQuality: e.target.checked })} />
          Bloom を標準品質へ下げる</label>
        <p className="text-sm text-muted-foreground">
          効果のないレバーは無効化しています。AudioLink 無効時や Bloom 無効時は対応する削減を算出しません。
        </p>
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="AudioLink・ポストプロセス負荷の評価" tabIndex={0}>
      <div className="stack">
        <div className="stack" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>AudioLink・PP 負荷</h2>
            <StatusIndicator tone={tones[report.status]}>{AUDIOLINK_STATUS_LABELS[report.status]}</StatusIndicator>
          </div>
          <p className="text-sm text-muted-foreground">
            {normalized.target === 'quest' ? 'Quest' : 'PC'} · {report.budget.hz} Hz /
            AudioLink {audio.enabled ? '有効' : '無効'} /
            追加 GPU 上限 {displayNumber(report.budget.gpuMs.limit)} ms（警告 {displayNumber(report.budget.gpuMs.warn)} ms）/
            追加 VRAM 上限 {displayNumber(report.budget.vramMb.limit)} MB（警告 {displayNumber(report.budget.vramMb.warn)} MB）
          </p>
        </div>

        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {metrics.map(metric => {
            const over = metric.status === 'over'
            const barColor = metric.utilization > 100 ? 'bg-destructive'
              : metric.utilization >= 85 ? 'bg-warning' : 'bg-success'
            return <div key={metric.key} className="rounded border bg-surface-0 p-3">
              <dt className="spread gap-2 text-sm text-muted-foreground">
                <span>{metric.label}</span>
                <span className="shrink-0 tabular-nums">{Math.round(metric.utilization)}%</span>
              </dt>
              <dd className="num tabular-nums">
                <span className="value">{displayNumber(metric.value)}</span> / {displayNumber(metric.limit)} {metric.unit}
                {metric.status === 'over' && <span className="ml-2 text-sm text-destructive">
                  +{displayNumber(metric.value - metric.limit)} 超過
                </span>}
                <div className="mt-2 h-1.5 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
                  <div className={'h-full rounded ' + barColor}
                    style={{ width: Math.min(metric.utilization, 100) + '%' }} />
                </div>
              </dd>
            </div>
          })}
        </dl>

        <h3>Before → After 削減</h3>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {summary.map(({ title, item, unit }) => <div key={title} className="rounded border bg-surface-0 p-3">
            <dt className="text-sm text-muted-foreground">{title}</dt>
            <dd className="num tabular-nums">
              <span>{displayNumber(item.before)} → {displayNumber(item.after)}</span>{' '}
              <span className="text-muted-foreground">{unit}</span>
              <div className={`mt-1 text-sm ${item.amount > 0 ? 'text-success' : 'text-muted-foreground'}`}>
                -{displayNumber(item.amount)} {unit}（-{displayNumber(item.percent)}%）
              </div>
            </dd>
          </div>)}
        </dl>

        <h3>AudioLink / ポストプロセス内訳</h3>
        <div className="overflow-x-auto" role="region" aria-label="AudioLink / ポストプロセス内訳" tabIndex={0}>
          <table aria-label="AudioLink とポストプロセスの負荷内訳">
            <thead><tr>
              <th scope="col">項目</th>
              <th scope="col" className="text-right">Before GPU</th>
              <th scope="col" className="text-right">After GPU</th>
              <th scope="col" className="text-right">Before VRAM</th>
              <th scope="col" className="text-right">After VRAM</th>
            </tr></thead>
            <tbody>
              {report.breakdown.map(row => <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td className="num text-right tabular-nums">{displayNumber(row.beforeGpuMs)} ms</td>
                <td className="num text-right tabular-nums">{displayNumber(row.afterGpuMs)} ms</td>
                <td className="num text-right tabular-nums">{displayNumber(row.beforeVramMb)} MB</td>
                <td className="num text-right tabular-nums">{displayNumber(row.afterVramMb)} MB</td>
              </tr>)}
            </tbody>
          </table>
        </div>

        <h3>Quest 互換性・VR 酔い警告</h3>
        {report.warnings.length > 0
          ? <ul className="stack list-disc pl-5">{report.warnings.map(warning =>
            <li key={warning} className="text-warning">{digits(warning)}</li>)}</ul>
          : <p className="text-sm text-muted-foreground">現在の設定に警告はありません。</p>}
        {report.errors.length > 0 && <div role="alert" className="text-sm text-warning">
          <ul className="stack list-disc pl-5">{report.errors.map(error => <li key={error}>{digits(error)}</li>)}</ul>
        </div>}

        <h3>Quest フォールバック設計チェックリスト</h3>
        <ul className="list-disc space-y-1 pl-5">{report.fallbackChecklist.map(item =>
          <li key={item}>{digits(item)}</li>)}</ul>

        <h3>改善提案</h3>
        {report.recommendations.length === 1
          ? <p className="rounded border bg-surface-0 p-3">{digits(report.recommendations[0])}</p>
          : <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(tip =>
            <li key={tip}>{digits(tip)}</li>)}</ol>}
        <p className="text-sm text-muted-foreground">{report.assumption}</p>

        <AudioLinkExport input={normalized} report={report} />
      </div>
    </section>
  </div>
}
