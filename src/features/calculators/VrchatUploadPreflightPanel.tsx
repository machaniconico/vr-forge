import { useState } from 'react'
import { Download, Save } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, fail, toast } from '@/components/ui/common'
import { safeName } from '@/core/safeName'
import {
  VRCHAT_PREFLIGHT_PRESETS, VRCHAT_PREFLIGHT_PROFILES, VRCHAT_PREFLIGHT_PROFILE_LABELS,
  VRCHAT_PREFLIGHT_SEVERITY_LABELS, VRCHAT_PREFLIGHT_STATUS_LABELS, buildVrchatPreflightJson,
  buildVrchatPreflightMarkdown, evaluateVrchatUploadPreflight,
  type PreflightSeverity, type VrchatPreflightStatus, type VrchatUploadPreflightFlags,
  type VrchatUploadPreflightInput, type VrchatUploadPreflightMetrics,
} from '@/core/vrchatUploadPreflight'
import { exportTextFile } from '@/lib/tauriBridge'

type MetricKey = keyof VrchatUploadPreflightMetrics
type FlagKey = keyof VrchatUploadPreflightFlags

const statusTones = { ready: 'ok', 'ready-with-warnings': 'warn', blocked: 'error' } as const
const statusBars = { ready: 'bg-success', 'ready-with-warnings': 'bg-warning', blocked: 'bg-destructive' } as const
const severityTones = { pass: 'ok', warn: 'warn', fail: 'error' } as const

const metricFields: Readonly<Record<MetricKey, { label: string; step: number }>> = {
  downloadSizeMb: { label: 'ダウンロード容量 (MB)', step: 0.1 },
  uncompressedSizeMb: { label: '非圧縮容量 (MB)', step: 0.1 },
  triangles: { label: '三角形数', step: 1 },
  materials: { label: 'マテリアル数', step: 1 },
  textureMemoryMb: { label: 'テクスチャメモリ (MB)', step: 0.1 },
  syncedBits: { label: '同期パラメーター (Synced Bits)', step: 1 },
  physBoneComponents: { label: 'PhysBone 数', step: 1 },
  physBoneColliders: { label: 'PhysBone コライダー数', step: 1 },
  rankedContacts: { label: 'Ranked Contacts 数', step: 1 },
  audioSources: { label: 'Audio Sources 数', step: 1 },
  realtimeLights: { label: 'リアルタイムライト数', step: 1 },
  shaderWarnings: { label: 'シェーダー警告数', step: 1 },
}

const avatarGroups: readonly { title: string; keys: readonly MetricKey[] }[] = [
  { title: '容量', keys: ['downloadSizeMb', 'uncompressedSizeMb'] },
  { title: 'モデル・マテリアル', keys: ['triangles', 'materials', 'textureMemoryMb'] },
  {
    title: 'アバター機能',
    keys: ['syncedBits', 'physBoneComponents', 'physBoneColliders', 'rankedContacts', 'audioSources', 'realtimeLights', 'shaderWarnings'],
  },
]

const worldGroups: readonly { title: string; keys: readonly MetricKey[] }[] = [
  { title: '容量', keys: ['downloadSizeMb', 'uncompressedSizeMb'] },
  { title: 'ワールド', keys: ['triangles', 'materials', 'textureMemoryMb', 'realtimeLights', 'shaderWarnings'] },
]

const flagFields: readonly { key: FlagKey; label: string }[] = [
  { key: 'blueprintIdVerified', label: 'Blueprint ID を確認済み' },
  { key: 'thumbnailSet', label: 'サムネイルを設定済み' },
  { key: 'writeDefaultsConsistent', label: 'Write Defaults を統一済み' },
  { key: 'androidBuildTargetReady', label: 'Android ビルドターゲットを準備済み' },
  { key: 'questShaderCompatible', label: 'Quest 対応シェーダーを確認済み' },
  { key: 'sdkVersionCurrent', label: 'VRChat SDK を最新版に更新済み' },
  { key: 'occlusionBaked', label: 'Occlusion をベイク済み' },
]

const filters: readonly { value: 'all' | PreflightSeverity; label: string }[] = [
  { value: 'all', label: 'すべて' },
  { value: 'pass', label: '合格' },
  { value: 'warn', label: '注意' },
  { value: 'fail', label: '不合格' },
]

function clonePreset(selected: VrchatUploadPreflightInput): VrchatUploadPreflightInput {
  return {
    targetName: selected.targetName,
    profile: selected.profile,
    metrics: { ...selected.metrics },
    flags: { ...selected.flags },
  }
}

const finiteOrZero = (value: number) => Number.isFinite(value) ? value : 0

export function VrchatUploadPreflightPanel() {
  const [input, setInput] = useState<VrchatUploadPreflightInput>(() => clonePreset(VRCHAT_PREFLIGHT_PRESETS[0]))
  const [preset, setPreset] = useState(VRCHAT_PREFLIGHT_PRESETS[0].id)
  const [filter, setFilter] = useState<'all' | PreflightSeverity>('all')
  const [busy, setBusy] = useState('')
  const report = evaluateVrchatUploadPreflight(input)
  const status: VrchatPreflightStatus = report.status
  const groups = input.profile === 'cross-world' ? worldGroups : avatarGroups
  const visibleChecks = filter === 'all' ? report.checks : report.checks.filter((check) => check.status === filter)

  function update(patch: Partial<Pick<VrchatUploadPreflightInput, 'targetName' | 'profile'>>) {
    setPreset('')
    setInput((current) => ({ ...current, ...patch }))
  }
  function updateMetric(key: MetricKey, value: number) {
    setPreset('')
    setInput((current) => ({ ...current, metrics: { ...current.metrics, [key]: value } }))
  }
  function updateFlag(key: FlagKey, value: boolean) {
    setPreset('')
    setInput((current) => ({ ...current, flags: { ...current.flags, [key]: value } }))
  }

  async function exportReport(kind: 'md' | 'json') {
    setBusy(kind)
    try {
      const filename = safeName(input.targetName) + '_VRChatPreflight.' + kind
      const content = kind === 'md' ? buildVrchatPreflightMarkdown(report) : buildVrchatPreflightJson(report)
      if (await exportTextFile(filename, content)) toast(filename + ' を保存しました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  async function saveBenchmark() {
    setBusy('benchmark')
    try {
      const metrics = input.metrics
      app().saveBenchmark({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        title: 'VRChat 公開プリフライト / ' + (input.targetName.trim() || 'Unnamed'),
        headsetId: app().selectedHeadsetId,
        category: 'vrchat-upload-preflight',
        source: 'simulation',
        inputs: {
          targetName: input.targetName,
          profile: input.profile,
          ...Object.fromEntries(Object.entries(metrics).map(([key, value]) => [key, finiteOrZero(value)])),
          ...input.flags,
        },
        beforeMetrics: {},
        afterMetrics: {
          '公開準備スコア': report.readyScore,
          '合格': report.summary.pass,
          '注意': report.summary.warn,
          '不合格': report.summary.fail,
          'ダウンロード容量 MB': finiteOrZero(metrics.downloadSizeMb),
          '非圧縮容量 MB': finiteOrZero(metrics.uncompressedSizeMb),
          '三角形数': finiteOrZero(metrics.triangles),
          'マテリアル数': finiteOrZero(metrics.materials),
          'テクスチャメモリ MB': finiteOrZero(metrics.textureMemoryMb),
          '同期ビット': finiteOrZero(metrics.syncedBits),
        },
        notes: buildVrchatPreflightMarkdown(report),
      })
      await app().savePersistence()
      if (app().persistenceError) return
      toast('Portfolio ベンチマークを保存しました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0" aria-label="VRChat 公開プリフライト入力">
      <div className="stack">
        <h2>VRChat 公開プリフライト</h2>
        <label className="field">プリセット
          <select value={preset} onChange={(event) => {
            const selected = VRCHAT_PREFLIGHT_PRESETS.find((item) => item.id === event.target.value)
            if (!selected) return
            setInput(clonePreset(selected))
            setPreset(selected.id)
            setFilter('all')
          }}>
            <option value="" disabled>カスタム</option>
            {VRCHAT_PREFLIGHT_PRESETS.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="field">対象名
          <input value={input.targetName} placeholder="AvatarOrWorld"
            onChange={(event) => update({ targetName: event.target.value })} />
        </label>
        <label className="field">プロファイル
          <select value={input.profile} onChange={(event) => {
            const profile = event.target.value
            if (VRCHAT_PREFLIGHT_PROFILES.includes(profile as VrchatUploadPreflightInput['profile'])) {
              update({ profile: profile as VrchatUploadPreflightInput['profile'] })
            }
          }}>
            {VRCHAT_PREFLIGHT_PROFILES.map((profile) => <option key={profile} value={profile}>
              {VRCHAT_PREFLIGHT_PROFILE_LABELS[profile]}
            </option>)}
          </select>
        </label>

        {groups.map((group) => <section key={group.title} className="stack border-t pt-3">
          <h3>{group.title}</h3>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-2">
            {group.keys.map((key) => {
              const field = metricFields[key]
              const value = input.metrics[key]
              return <label key={key} className="field min-w-0">{field.label}
                <input className="num" type="number" min={0} step={field.step}
                  aria-label={field.label}
                  value={Number.isFinite(value) ? value : ''}
                  onChange={(event) => updateMetric(key, event.target.valueAsNumber)} />
              </label>
            })}
          </div>
        </section>)}

        <section className="stack border-t pt-3">
          <h3>公開前チェック</h3>
          {flagFields.map(({ key, label }) => <label key={key} className="row">
            <input type="checkbox" checked={input.flags[key]}
              onChange={(event) => updateFlag(key, event.target.checked)} />
            {label}
          </label>)}
        </section>
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="VRChat 公開プリフライト判定" tabIndex={0}>
      <div className="stack">
        <div className="stack" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>総合判定</h2>
            <StatusIndicator tone={statusTones[status]}>{VRCHAT_PREFLIGHT_STATUS_LABELS[status]}</StatusIndicator>
          </div>
          <div>
            <div className="spread text-sm">
              <span>公開準備スコア</span>
              <span className="num tabular-nums">{report.readyScore} / 100</span>
            </div>
            <div className="mt-1 h-2 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
              <div className={'h-full rounded ' + statusBars[status]}
                style={{ width: report.readyScore + '%' }} />
            </div>
          </div>
          <span className="num tabular-nums">
            合格 {report.summary.pass} / 注意 {report.summary.warn} / 不合格 {report.summary.fail}
          </span>
        </div>

        {report.errors.length > 0 && <div role="alert" className="rounded border border-destructive p-3 text-destructive">
          <strong>入力エラー</strong>
          <ul className="mt-1 list-disc pl-5">
            {report.errors.map((error, index) => <li key={index} className="[overflow-wrap:anywhere]">{error}</li>)}
          </ul>
        </div>}

        <div className="actions flex-wrap border-t pt-3">
          <button type="button" disabled={!!busy} onClick={() => void exportReport('md')}>
            <Download size={16} aria-hidden />{busy === 'md' ? 'Markdown 保存中' : 'Markdown 保存'}
          </button>
          <button type="button" disabled={!!busy} onClick={() => void exportReport('json')}>
            <Download size={16} aria-hidden />{busy === 'json' ? 'JSON 保存中' : 'JSON 保存'}
          </button>
          <button type="button" className="primary" disabled={!!busy} onClick={() => void saveBenchmark()}>
            <Save size={16} aria-hidden />{busy === 'benchmark' ? 'ベンチマーク保存中' : 'Portfolio ベンチマーク保存'}
          </button>
        </div>

        <div className="spread flex-wrap gap-2">
          <h3>チェック項目</h3>
          <div className="actions flex-wrap" role="group" aria-label="状態で絞り込み">
            {filters.map(({ value, label }) => <button key={value} type="button"
              className={filter === value ? 'primary min-h-11' : 'min-h-11'}
              aria-pressed={filter === value} onClick={() => setFilter(value)}>
              {label} ({value === 'all' ? report.checks.length : report.summary[value]})
            </button>)}
          </div>
        </div>
        <ul className="divide-y divide-border">
          {visibleChecks.map((check) => <li key={check.id} className="stack py-3">
            <div className="spread flex-wrap gap-2">
              <span className="row flex-wrap gap-2">
                <StatusIndicator tone={severityTones[check.status]}>
                  {VRCHAT_PREFLIGHT_SEVERITY_LABELS[check.status]}
                </StatusIndicator>
                <strong>{check.title}</strong>
              </span>
              <span className="rounded-chip bg-surface-0 px-2 text-[12px] text-muted-foreground">{check.category}</span>
            </div>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{check.detail}</p>
            {(check.status !== 'pass' || check.toolLink) && <div className="spread flex-wrap gap-2">
              {check.status !== 'pass' && <p className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{check.actionHint}</p>}
              {check.toolLink && <button type="button" onClick={() => app().openDeepLink(check.toolLink!)}>
                ツールを開く
              </button>}
            </div>}
          </li>)}
          {visibleChecks.length === 0 && <li className="py-3 text-muted-foreground">該当する項目はありません。</li>}
        </ul>
      </div>
    </section>
  </div>
}
