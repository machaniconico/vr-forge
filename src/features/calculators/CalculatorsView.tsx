import { HmdPortingPanel } from './HmdPortingPanel'
import { ThermalBatteryPanel } from './ThermalBatteryPanel'
import { BottleneckWizardPanel } from './BottleneckWizardPanel'
import { WorldLightingBudgetPanel } from './WorldLightingBudgetPanel'
import { WorldRenderBudgetPanel } from './WorldRenderBudgetPanel'
import { UdonSyncBudgetPanel } from './UdonSyncBudgetPanel'
import { AudioLinkPostProcessPanel } from './AudioLinkPostProcessPanel'
import { VrchatAudioBudgetPanel } from './VrchatAudioBudgetPanel'
import { VrchatMemoryBudgetPanel } from './VrchatMemoryBudgetPanel'
import { VrchatLodShaderBudgetPanel } from './VrchatLodShaderBudgetPanel'
import { VrchatAnimatorAuditPanel } from './VrchatAnimatorAuditPanel'
import { VrchatUploadPreflightPanel } from './VrchatUploadPreflightPanel'
import { PhysBoneBudgetPanel } from './PhysBoneBudgetPanel'
import { FoveatedRenderingPanel } from './FoveatedRenderingPanel'
import { MrPlayspacePanel } from './MrPlayspacePanel'
import { NetcodeBudgetPanel, netcodeFields } from './NetcodeBudgetPanel'
import { SpatialUiChecker, spatialFields } from './SpatialUiChecker'
import { PreflightAuditPanel } from './PreflightAuditPanel'
import ProfilerLogCompare from './ProfilerLogCompare'
import { HeadsetDetails } from './HeadsetDetails'
import { LocalProjectAudit } from './LocalProjectAudit'
import { UnityQuestAuditPanel } from './UnityQuestAuditPanel'
import { errorMessage } from '@/core/display'
import { useState, useEffect, useRef } from 'react'
import { Save, Download } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Tabs, app, headset, toast, fail, digits } from '@/components/ui/common'
import { OpticsCharts, FrameCharts, SavedBenchmarks } from './CalculatorCharts'
import {
  BENCHMARK_PANELS, CALCULATOR_CATEGORIES, CALCULATOR_PANELS, MODEL_AUDIT_CATEGORY, PROFILER_CATEGORY,
  filterCalculatorPanels, type CalculatorCategory,
} from '@/data/catalog'
import * as optics from '@/core/optics'
import * as spatial from '@/core/spatialMath'
import {
  calculateComfortScore,
  auditOptimization,
  auditMetricLabels,
  buildAuditMarkdown,
  parseEngineAuditJson,
  type AuditTarget,
  type ComfortInput,
  type EngineAudit,
  type Finding,
} from '@/core/comfort'
import { exportTextFile, getPlatformCapabilities } from '@/lib/tauriBridge'
import type { PresetValue } from '@/data/curriculum'
import type { HeadsetProfile } from '@/core/headsets'
const panels = [...CALCULATOR_PANELS, ...BENCHMARK_PANELS]
const names = panels.map(panel => panel.name)
const ids: string[] = panels.map(panel => panel.id)
const choiceLabels: Readonly<Record<string, string>> = {
  off: '無効', low: '弱', medium: '中', high: '強', quest: 'Quest', pcvr: 'PC VR', vrchat: 'VRChat',
  smooth: '連続', teleport: 'テレポート', 'room-scale': 'ルームスケール', snap: 'スナップ',
  physical: '実際の身体の向き', openxr: 'OpenXR', unity: 'Unity', unreal: 'Unreal', blender: 'Blender',
  Euler: 'オイラー角', Quaternion: 'クォータニオン',
}
const auditKeys = [
  'cpuMs',
  'gpuMs',
  'drawCalls',
  'triangles',
  'materials',
  'skinnedMeshes',
  'transparentMaterials',
] as const
const isAuditKey = (key: string): key is (typeof auditKeys)[number] => auditKeys.some((auditKey) => key === auditKey)
const systems = ['openxr', 'unity', 'unreal', 'blender'] as const
type Values = Record<string, PresetValue>
type Field =
  | [string, string, number, number, number, number?]
  | [string, string, boolean]
  | [string, string, readonly string[]]
export function calculatorFields(index: number, v: Values): Field[] {
  const h = headset()
  const hz: Field = ['hz', '目標 Hz', h.refreshRates.includes(90) ? 90 : (h.refreshRates[0] ?? 90), 1, 500]
  const times: Field[] = [
    ['cpuMs', 'CPU ms', 3, 0, 1000, 0.1],
    ['gpuMs', 'GPU ms', 7, 0, 1000, 0.1],
  ]
  if (ids[index] === 'spatial-ui') return spatialFields.map(field => [...field])
  if (ids[index] === 'netcode-budget') return netcodeFields.map(field => [...field])
  switch (index) {
    case 0:
      return [
        ['width', '片眼幅 px', h.width, 1, 32768],
        ['height', '片眼高さ px', h.height, 1, 32768],
        ['fovHorizontal', '水平 FOV deg', h.fovHorizontal, 1, 180, 0.1],
        ['fovVertical', '垂直 FOV deg', h.fovVertical, 1, 180, 0.1],
        ['axisSeparation', '左右眼軸の開き deg', 14, 0, 90, 0.1],
        ['renderScale', 'レンダースケール', 1, 0.1, 4, 0.05],
        hz,
        ...times,
        ['compositorMs', 'コンポジター時間 ms', 1, 0, 1000, 0.1],
        ['trackingMs', 'トラッキング時間 ms', 1, 0, 1000, 0.1],
        ['queuedFrames', '待機フレーム', 0, 0, 10],
        ['transportMs', '転送 ms', 0, 0, 1000, 0.1],
        ['pixelResponseMs', '応答 ms', 1, 0, 1000, 0.1],
      ]
    case 1:
      return [
        hz,
        ...times,
        ['compositorMs', 'コンポジター時間 ms', 1, 0, 1000, 0.1],
        [
          'target',
          '監査対象',
          h.gpuArchitecture === 'Tile-Based' ? ['quest', 'pcvr', 'vrchat'] : ['pcvr', 'quest', 'vrchat'],
        ],
        ['ffr', 'FFR', ['off', 'low', 'medium', 'high']],
        ['msaa', 'MSAA 4x', false],
        ['asw', 'ASW', false],
        ...Object.entries({
          drawCalls: 100,
          triangles: 60000,
          skinnedMeshes: 2,
          materials: 6,
          transparentMaterials: 2,
        }).flatMap(([k, n]): Field[] => isAuditKey(k) ? [[k, auditMetricLabels[k], n, 0, 1e9]] : []),
      ]
    case 2:
      return [
        ['user', '実 IPD mm', 64, 50, 80, 0.1],
        ['rendered', '描画 IPD mm', 64, 50, 80, 0.1],
        ['distance', '距離 m', 2, 0.01, 1000, 0.1],
        ['locomotion', '移動', ['smooth', 'teleport', 'room-scale']],
        ['rotation', '回転', ['snap', 'physical', 'smooth']],
        ['speedMps', '速度 m/s', 2, 0, 100, 0.1],
        ['accelerationMps2', '加速度 m/s²', 1, 0, 100, 0.1],
        ['angularSpeedDeg', '角速度 deg/s', 60, 0, 720],
        ['vignettePercent', 'ビネット %', 30, 0, 100],
        ['frameTimeMs', 'フレーム ms', 10, 0, 1000, 0.1],
        hz,
        ['motionToPhotonMs', 'Motion-to-Photon ms', 20, 0, 1000, 0.1],
        ['horizonStable', '水平線を固定', true],
      ]
    default:
      return [
        ['from', '入力座標系', systems],
        ['unrealCentimeters', 'Unreal を cm で表示', true],
        ...['x', 'y', 'z'].map((k, i): Field => [k, k.toUpperCase(), i + 1, -1e6, 1e6, 0.1]),
        ['mode', '回転', ['Euler', 'Quaternion']],
        ...(v.mode === 'Quaternion'
          ? ['qx', 'qy', 'qz', 'qw'].map((k, i): Field => [k, k, i === 3 ? 1 : 0, -100, 100, 0.01])
          : ['yaw', 'pitch', 'roll'].map((k, i): Field => [
              k,
              ['ヨー deg', 'ピッチ deg', 'ロール deg'][i],
              i ? 0 : 30,
              i === 1 ? -90 : -360,
              i === 1 ? 90 : 360,
              0.1,
            ])),
      ]
  }
}
/**
 * フィールドの期待型に合わない値(preset 由来)は未指定扱いにする。
 * Number(true) === 1 を有効値にすると、custom 機材の保存済み設定が 1px で上書きされる。
 */
function typedInput(d: Field[2], value: PresetValue | undefined) {
  const fits = typeof d === 'object' ? d.includes(value as string)
    : typeof d === 'boolean' ? typeof value === 'boolean'
    : typeof value !== 'boolean'
  return fits ? value : undefined
}
export function resolveInputs(schema: Field[], raw: Values) {
  const values: Values = {},
    errors: Record<string, string> = {}
  for (const [k, label, d, min, max, step] of schema) {
    const value = typedInput(d, raw[k]) ?? (typeof d === 'object' ? d[0] : d)
    if (typeof d === 'number') {
      const n = Number(value)
      if (value === '' || !Number.isFinite(n) || n < min! || n > max! || (!step && !Number.isInteger(n)))
        errors[k] = label + ' は ' + min + '〜' + max
      values[k] = n
    } else values[k] = value
  }
  return { values, errors }
}
interface Result {
  label: string
  value: number
  unit: string
  limit: number
  pass: boolean
  metrics: Record<string, number>
  findings?: Finding[]
  report?: string
  before?: Record<string, number>
  detail?: string
}
function displayMetric(label: string, value: number) {
  if (label.endsWith('MPix/s') || label.endsWith('Hz')) return value.toFixed(1)
  if (label.endsWith('PPD') || label.endsWith('ms')) return value.toFixed(2)
  return round(value)
}
const round = (n: number) => Number(n.toFixed(4))
function compute(index: number, v: Values, raw: Values, audit?: EngineAudit): Result {
  const n = v as Record<string, number>
  const { hz, width, height, fovHorizontal, fovVertical, renderScale, gpuMs, cpuMs } = n
  if (index === 0) {
    const ppd = optics.calculatePpd(width, height, fovHorizontal, fovVertical),
      r = optics.calculateRenderResolution(width, height, renderScale),
      latency = optics.estimateMotionToPhoton({
        hz,
        cpuMs,
        gpuMs,
        trackingMs: n.trackingMs,
        compositorMs: n.compositorMs,
        queuedFrames: n.queuedFrames,
        transportMs: n.transportMs,
        pixelResponseMs: n.pixelResponseMs,
      })
    return {
      label: '平均 PPD',
      value: ppd.average,
      unit: 'px/deg',
      limit: 20,
      pass: ppd.average >= 20,
      metrics: {
        '水平 PPD': ppd.horizontal,
        '垂直 PPD': ppd.vertical,
        '描画幅 px': r.width,
        '描画高さ px': r.height,
        '両眼 MPix/s': optics.calculateMPixPerSecond(r.width, r.height, hz),
        'Motion-to-Photon ms': latency.totalMs,
      },
    }
  }
  if (index === 1) {
    const b = optics.calculateFrameBudget(hz),
      r = optics.estimateRenderCost({
        hz,
        architecture: headset().gpuArchitecture,
        baseGpuMs: gpuMs,
        msaa4x: !!v.msaa,
        asw: !!v.asw,
        ffr: v.ffr as optics.FfrLevel,
      })
    const manual = Object.fromEntries(
      auditKeys.filter((k) => !audit || Object.hasOwn(raw, k)).map((k) => [k, n[k]]),
    )
    const result = auditOptimization(v.target as AuditTarget, { ...audit?.metrics, ...manual }, hz)
    return {
      label: '推定 GPU 時間',
      value: r.gpuMs,
      unit: 'ms',
      limit: r.appBudgetMs,
      pass: Math.max(cpuMs, r.gpuMs) + n.compositorMs <= r.appBudgetMs,
      metrics: {
        'GPU 時間 ms': r.gpuMs,
        'CPU 時間 ms': cpuMs,
        'コンポジター時間 ms': n.compositorMs,
        '予算 ms': b.frameMs,
        'CPU 配分 ms': b.cpuMs,
        'GPU 配分 ms': b.gpuMs,
        'Compositor ms': b.compositorMs,
        'App Hz': r.appRenderHz,
        'MSAA 増分 ms': r.msaaExtraMs,
        'FFR 削減 ms': r.ffrSavingsMs,
        '再投影 ms': r.reprojectionMs,
      },
      before: { 'GPU 時間 ms': gpuMs },
      findings: result.findings,
      report: buildAuditMarkdown(result, audit),
    }
  }
  if (index === 2) {
    const ipd = spatial.calculateIpd(n.user, n.rendered, n.distance),
      c = calculateComfortScore({ ...v, targetHz: hz } as unknown as ComfortInput)
    return {
      label: 'コンフォートスコア',
      value: c.score,
      unit: '/ 100',
      limit: 80,
      pass: c.score >= 80,
      metrics: { スケール: ipd.scale, '輻輳角 deg': ipd.convergenceDegrees, スコア: c.score },
      findings: c.priorities,
    }
  }
  const { x, y, z, yaw, pitch, roll } = n
  const q =
    v.mode === 'Quaternion'
      ? spatial.normalizeQuaternion({ x: n.qx, y: n.qy, z: n.qz, w: n.qw })
      : spatial.eulerToQuaternion({ yaw, pitch, roll })
  const e = spatial.quaternionToEuler(q),
    axis = spatial.quaternionToAxisAngle(q)
  const metrics: Record<string, number> = {
    'ヨー deg': e.yaw,
    'ピッチ deg': e.pitch,
    'ロール deg': e.roll,
    '回転角 deg': axis.angle,
  }
  for (const system of systems) {
    const pose = spatial.convertPose(
      { position: { x, y, z }, rotation: q },
      v.from as spatial.CoordinateSystem,
      system,
      { unrealCentimeters: !!v.unrealCentimeters },
    )
    for (const [k, m] of Object.entries(pose.position))
      metrics[system + ' ' + k + (system === 'unreal' && v.unrealCentimeters ? ' cm' : ' m')] = m
    for (const [k, m] of Object.entries(pose.rotation)) metrics[system + ' q' + k] = m
  }
  return {
    label: 'ピッチ角',
    value: e.pitch,
    limit: 85,
    unit: 'deg',
    pass: !e.gimbalLock,
    metrics,
    detail: '回転軸 XYZ = ' + Object.values(axis.axis).map(round).join(' / '),
  }
}
export default function CalculatorsView() {
  const id = useAppStore((s) => s.selectedHeadsetId),
    preset = app().deepLinkPayload?.presetParams ?? {}
  const linkedPanel = typeof preset.panel === 'string' && ids.includes(preset.panel) ? preset.panel : undefined
  const [selectedId, setSelectedId] = useState(linkedPanel ?? ids[0] ?? '')
  const [category, setCategory] = useState<CalculatorCategory>('all')
  const [query, setQuery] = useState('')
  const filtered = filterCalculatorPanels(category, query)
  const filteredIds: string[] = filtered.map((panel) => panel.id)
  const activeId = filteredIds.includes(selectedId) ? selectedId : (filteredIds[0] ?? '')
  const tabIndex = Math.max(0, filteredIds.indexOf(activeId))
  const index = Math.max(0, ids.indexOf(activeId))
  const clearFilters = () => {
    setCategory('all')
    setQuery('')
  }
  useEffect(() => {
    if (!linkedPanel) return
    setCategory('all')
    setQuery('')
    setSelectedId(linkedPanel)
  }, [linkedPanel])
  useEffect(() => {
    if (activeId) app().remember({ calculatorsPanel: activeId })
  }, [activeId])
  const h = headset()
  return (
    <>
      <div className="row flex-wrap min-w-0">
        <div className="segmented max-w-full flex-wrap" role="group" aria-label="計算機カテゴリ">
          {CALCULATOR_CATEGORIES.map((item) => (
            <button key={item.id} type="button" aria-pressed={category === item.id}
              onClick={() => setCategory(item.id)}>{item.label}</button>
          ))}
        </div>
        <input type="search" className="min-w-0 flex-1 basis-56" aria-label="計算機を絞り込む"
          placeholder="計算機を検索（例: VRChat / PPD / Udon）" value={query}
          onChange={(event) => setQuery(event.target.value)} />
        <span className="num text-muted-foreground tabular-nums">{filtered.length} / {panels.length}</span>
        {(category !== 'all' || query.trim() !== '') && (
          <button type="button" onClick={clearFilters}>クリア</button>
        )}
      </div>
      {filtered.length ? (
        <Tabs names={filtered.map((panel) => panel.name)} index={tabIndex}
          change={(next) => setSelectedId(filteredIds[next])}>
          {activeId === 'store-preflight' ? <PreflightAuditPanel /> :
            activeId === 'netcode-budget' ? <NetcodeBudgetPanel /> :
            activeId === 'mr-playspace' ? <MrPlayspacePanel /> :
            activeId === 'world-lighting-budget' ? <WorldLightingBudgetPanel /> :
            activeId === 'world-render-budget' ? <WorldRenderBudgetPanel /> :
            activeId === 'udon-sync-budget' ? <UdonSyncBudgetPanel /> :
            activeId === 'audiolink-postprocess-budget' ? <AudioLinkPostProcessPanel /> :
            activeId === 'vrchat-audio-budget' ? <VrchatAudioBudgetPanel /> :
            activeId === 'vrchat-memory-budget' ? <VrchatMemoryBudgetPanel /> :
            activeId === 'vrchat-lod-shader-budget' ? <VrchatLodShaderBudgetPanel /> :
            activeId === 'vrchat-animator-audit' ? <VrchatAnimatorAuditPanel /> :
            activeId === 'vrchat-upload-preflight' ? <VrchatUploadPreflightPanel /> :
            activeId === 'physbone-budget' ? <PhysBoneBudgetPanel /> :
            activeId === 'foveated-rendering' ? <FoveatedRenderingPanel /> :
            activeId === 'bottleneck-wizard' ? <BottleneckWizardPanel /> :
            activeId === 'hmd-porting' ? <HmdPortingPanel /> :
            activeId === 'thermal-battery' ? <ThermalBatteryPanel /> :
            activeId === 'spatial-ui' ?
            <SpatialUiChecker name={h.name} ppd={optics.headsetPpd(h)} /> :
            activeId === PROFILER_CATEGORY ? <ProfilerLogCompare /> : activeId === MODEL_AUDIT_CATEGORY ?
            <section className="panel scroll pad"><SavedBenchmarks category={MODEL_AUDIT_CATEGORY} /></section> :
            <Calculator key={id + index} index={index} preset={preset} />}
        </Tabs>
      ) : (
        <section className="panel pad stack" role="status">
          <p>条件に一致する計算機がありません。</p>
          <button type="button" className="self-start" onClick={clearFilters}>フィルタを解除</button>
        </section>
      )}
    </>
  )
}
type OpticsInput = Pick<HeadsetProfile, 'width' | 'height' | 'fovHorizontal' | 'fovVertical'> & { hz: number }
/**
 * 光学パネルの入力を custom 機材へ反映した結果。変化が無ければ null。
 * 保存済みの refreshRates は潰さず、既存に無い Hz だけを 1 つ追加する。added はこのフォームが前回追加した Hz で、
 * 入力途中の値(1 → 12 → 120)が積み上がらないよう次の反映時に差し替える。
 */
export function customHeadsetUpdate(h: HeadsetProfile, v: OpticsInput, added?: number) {
  const base = added === undefined ? h.refreshRates : h.refreshRates.filter((r) => r !== added),
    kept = base.includes(v.hz),
    refreshRates = kept ? base : [...base, v.hz].sort((a, b) => a - b)
  const same =
    h.width === v.width &&
    h.height === v.height &&
    h.fovHorizontal === v.fovHorizontal &&
    h.fovVertical === v.fovVertical &&
    refreshRates.length === h.refreshRates.length &&
    refreshRates.every((r, i) => r === h.refreshRates[i])
  if (same) return null
  const { hz: _hz, ...specs } = v
  return { profile: { ...h, ...specs, refreshRates }, added: kept ? undefined : v.hz }
}
function Calculator({ index, preset }: { index: number; preset: Readonly<Values> }) {
  const [raw, set] = useState<Values>(() => (ids[index] === preset.panel
      // 文字列化や数値化で例外になる値(オブジェクトなど)は引き継がない
      ? Object.fromEntries(Object.entries(preset).filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)))
      : {})),
    [audit, setAudit] = useState<EngineAudit>(),
    [error, setError] = useState(''),
    [saved, setSaved] = useState(''),
    timer = useRef<number>(0),
    edited = useRef(false),
    addedHz = useRef<number | undefined>(undefined)
  const h = headset(),
    schema = calculatorFields(index, raw),
    { values, errors } = resolveInputs(schema, raw)
  let result: Result | undefined,
    problem = ''
  if (!Object.keys(errors).length)
    try {
      result = compute(index, values, raw, audit)
    } catch (e) {
      problem = errorMessage(e, '入力値を確認してください')
    }
  const { width, height, fovHorizontal, fovVertical, hz } = values as Record<string, number>
  // 初回マウントや遷移だけでは保存しない。ユーザーが入力を変えたときだけ反映する
  useEffect(() => {
    if (index || h.id !== 'custom' || !result || !edited.current) return
    const next = customHeadsetUpdate(h, { width, height, fovHorizontal, fovVertical, hz }, addedHz.current)
    if (!next) return
    addedHz.current = next.added
    app().setCustomHeadset(next.profile)
  }, [width, height, fovHorizontal, fovVertical, hz, !!result])
  useEffect(() => () => clearTimeout(timer.current), [])
  const change = (k: string, value: PresetValue) => {
    edited.current = true
    set({ ...raw, [k]: value })
    setSaved('')
  }
  async function save(imported = false) {
    if (!result || (imported && !audit)) return
    setSaved('保存中')
    app().saveBenchmark({
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      title: names[index] + ' / ' + h.name,
      headsetId: h.id,
      category: ids[index],
      source: imported ? 'engine-audit' : 'simulation',
      inputs: imported ? { engine: audit!.engine, target: values.target, hz } : { ...values, architecture: h.gpuArchitecture },
      beforeMetrics: imported ? {} : result.before ?? {},
      afterMetrics: imported
        ? Object.fromEntries(Object.entries(audit!.metrics).flatMap(([key, v]) =>
          typeof v === 'number' ? [[auditMetricLabels[key as keyof typeof auditMetricLabels] + (key === 'gpuMs' || key === 'cpuMs' ? ' ms' : ''), v]] : []))
        : Object.fromEntries(Object.entries({ ...result.metrics, [result.label]: result.value }).map(([k, v]) => [k, round(v)])),
      notes: imported
        ? buildAuditMarkdown(auditOptimization(values.target as AuditTarget, audit!.metrics, hz), audit)
        : '推定条件　' + schema.map(([k, label]) => label + '=' + (choiceLabels[String(values[k])] ?? values[k])).join('、'),
    })
    await app().savePersistence()
    if (app().persistenceError) {
      setSaved('')
      return
    }
    toast('ベンチマークを保存しました', true)
    setSaved('保存済み')
    timer.current = window.setTimeout(() => setSaved(''), 2000)
  }
  return (
    <div className={index === 0 ? 'split optics' : 'split'}>
      <div className="panel scroll pad">
        <div className="stack">
          <h2>{digits(h.name)}</h2>
          {index === 0 && <HeadsetDetails headset={h} />}
          {index === 1 && (
            <>
              {getPlatformCapabilities().localProjectAudit ? <LocalProjectAudit /> :
                <><UnityQuestAuditPanel /><p className="text-muted-foreground">Web 版ではエンジンから出力した監査 JSON を読み込めます。</p></>}
              <label className="field">
                監査 JSON {audit?.engine}
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (!f) return
                    try {
                      const a = parseEngineAuditJson(await f.text())
                      setAudit(a)
                      setError('')
                      set((old) => ({
                        ...Object.fromEntries(Object.entries(old).filter(([k]) => !isAuditKey(k))),
                        ...a.metrics,
                      }))
                      setSaved('')
                    } catch (err) {
                      setError(errorMessage(err, '監査ファイルを読み込めませんでした'))
                    }
                  }}
                />
              </label>
              {error && (
                <p role="alert" className="text-destructive">
                  {error}
                </p>
              )}
            </>
          )}
          {schema.map(([k, label, d, min, max, step = 1]) => (
            <div key={k}>
              <label className="spread">
                <span className="num">
                  {label}
                  {audit && isAuditKey(k) && !Object.hasOwn(raw, k) ? ' (仮定)' : ''}
                </span>
                {typeof d === 'boolean' ? (
                  <input
                    type="checkbox"
                    checked={!!values[k]}
                    onChange={(e) => change(k, e.target.checked)}
                  />
                ) : typeof d === 'object' ? (
                  <select
                    className="num"
                    value={String(values[k])}
                    onChange={(e) => change(k, e.target.value)}
                  >
                    {d.map((o) => (
                      <option key={o} value={o}>{choiceLabels[o] ?? o}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="num w-[112px] text-right"
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    aria-invalid={!!errors[k]}
                    aria-describedby={errors[k] ? k : undefined}
                    value={String(typedInput(d, raw[k]) ?? (d || min === 0 ? d : ''))}
                    onChange={(e) => change(k, e.target.value)}
                    onKeyDown={(e) => {
                      if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                        e.preventDefault()
                        change(
                          k,
                          round(
                            Math.max(
                              min!,
                              Math.min(
                                max!,
                                Number(values[k]) +
                                  step * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1),
                              ),
                            ),
                          ),
                        )
                      }
                    }}
                  />
                )}
              </label>
              {errors[k] && (
                <small id={k} className="text-destructive num">
                  {errors[k]}
                </small>
              )}
            </div>
          ))}
        </div>
      </div>
      <section className="panel column">
        <div className="scroll pad">
          <div className="stack">
            <div className="spread">
              <h2>{result?.label ?? names[index]}</h2>
              {result && (
                <strong className={result.pass ? 'text-success' : 'text-warning'}>
                  {result.pass ? '目標内' : index === 3 ? 'ジンバルロック注意' : '目標外'}
                </strong>
              )}
            </div>
            <div className="num">
              <span className="value">{result?.value.toFixed(2) ?? '--'}</span>{' '}
              <span className="text-muted-foreground">{result?.unit}</span>
            </div>
            {problem && (
              <p role="alert" className="text-destructive">
                {problem}
              </p>
            )}
            {result && (
              <>
                <div className="row">
                  {index !== 1 && <div className="relative flex-1 bg-border h-2">
                    <div
                      className={'h-full ' + (result.pass ? 'bg-success' : 'bg-warning')}
                      style={{ width: Math.min(100, Math.abs(result.value / result.limit) * (index === 0 ? 80 : 100)) + '%' }}
                    />
                    {index === 0 && <span aria-hidden className="absolute left-4/5 -top-1 h-4 w-0.5 bg-foreground" />}
                  </div>}
                  <small className="num">
                    {index === 1 ? '目標予算 ' : '目安 '}{index === 3 ? '±' : ''}
                    {index === 1 ? result.limit.toFixed(2) : round(result.limit)} {result.unit}
                  </small>
                </div>
                {index === 1 && <FrameCharts cpu={Number(values.cpuMs)} gpu={result.value} compositor={Number(values.compositorMs)} budget={result.limit} />}
                {result.detail && <div className="num">{result.detail}</div>}
                {result.report && (
                  <button
                    className="self-end"
                    onClick={() => exportTextFile('audit.md', result!.report!).catch(fail)}
                  >
                    <Download />
                    監査 Markdown
                  </button>
                )}
                {audit?.warnings.map((w, i) => (
                  <p key={i} className="text-warning">
                    {w}
                  </p>
                ))}
                {result.findings?.map((f) => (
                  <details key={f.id}>
                    <summary className="text-warning">{digits(f.title)}</summary>
                    <p>{f.recommendation}</p>
                  </details>
                ))}
                <table>
                  <tbody>
                    {Object.entries(result.metrics).map(([k, n]) => (
                      <tr key={k}>
                        <th scope="row" className="num">
                          {k}
                        </th>
                        <td className="num text-right">{index <= 1 ? displayMetric(k, n) : round(n)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {index === 0 && result && <OpticsCharts horizontal={fovHorizontal} separation={Number(values.axisSeparation)}
              selected={{ ...h, width, height, fovHorizontal, fovVertical }} />}
            <SavedBenchmarks category={ids[index]} />
          </div>
        </div>
        <div className="footer actions">
          {audit && <button onClick={() => void save(true)} disabled={!result || !!saved}>監査値を保存</button>}
          <button className="primary" onClick={() => void save()} disabled={!result || !!saved}>
            <Save />
            {saved || 'ベンチマークとして保存'}
          </button>
        </div>
      </section>
    </div>
  )
}
