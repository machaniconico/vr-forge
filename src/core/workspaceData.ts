import type {
  Benchmark,
  PortfolioArtifact,
  PortfolioInput,
  PortfolioProfile,
  Snapshot,
} from './portfolioBuilder'
import type { PresetValue } from '../data/curriculum'

export const WORKSPACE_VERSION = 2

export function normalizeWorkspaceVersion(version: unknown): typeof WORKSPACE_VERSION {
  if (version === undefined || version === 1 || version === WORKSPACE_VERSION) return WORKSPACE_VERSION
  throw new Error('未対応のワークスペース形式です。保存データを保護するため読み込みを中止しました。')
}

export const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
export const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)
export const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : []
export function dictionary<T>(v: unknown, valid: (x: unknown) => x is T): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record(v)).filter((entry): entry is [string, T] => valid(entry[1])),
  )
}
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const metrics = (a: Record<string, unknown>) => ({
  beforeMetrics: dictionary(a.beforeMetrics, finite),
  afterMetrics: dictionary(a.afterMetrics, finite),
})
function normalizeProfile(value: unknown): PortfolioProfile {
  const p = record(value)
  return {
    name: str(p.name),
    targetRole: str(p.targetRole),
    focus: str(p.focus),
    bio: str(p.bio),
    githubUrl: str(p.githubUrl),
    xUrl: str(p.xUrl),
    zennUrl: str(p.zennUrl),
    setupSteps: str(p.setupSteps),
    knownLimitations: str(p.knownLimitations),
  }
}
function normalizeArtifact(a: Record<string, unknown>): PortfolioArtifact {
  return {
    id: str(a.id),
    title: str(a.title, '無題'),
    ...(Array.isArray(a.tags) ? { tags: strings(a.tags) } : {}),
    ...(Array.isArray(a.reproduction) ? { reproduction: strings(a.reproduction) } : {}),
    ...(typeof a.portfolioTemplateId === 'string' ? { portfolioTemplateId: a.portfolioTemplateId } : {}),
    ...(Array.isArray(a.metricLabels) ? { metricLabels: strings(a.metricLabels) } : {}),
    ...(typeof a.sampleTemplateId === 'string' ? { sampleTemplateId: a.sampleTemplateId } : {}),
    category: str(a.category),
    targetHeadset: str(a.targetHeadset),
    summary: str(a.summary),
    designIntent: str(a.designIntent),
    selfMadeScope: str(a.selfMadeScope),
    externalAssets: str(a.externalAssets),
    ...metrics(a),
    starProblem: str(a.starProblem),
    starApproach: str(a.starApproach),
    starResult: str(a.starResult),
    starLearning: str(a.starLearning),
    code: str(a.code),
    language: str(a.language),
    demoVideoUrl: str(a.demoVideoUrl),
    snapshotIds: strings(a.snapshotIds),
    benchmarkIds: strings(a.benchmarkIds),
    isSample: a.isSample === true,
    createdAt: str(a.createdAt),
  }
}
function normalizeSnapshot(a: Record<string, unknown>): Snapshot {
  const png = str(a.pngBase64).replace(/^data:image\/png;base64,/, '')
  return {
    id: str(a.id),
    sceneId: str(a.sceneId),
    headsetId: str(a.headsetId),
    capturedAt: str(a.capturedAt),
    width: finite(a.width) ? a.width : 0,
    height: finite(a.height) ? a.height : 0,
    params: dictionary(
      a.params,
      (v): v is PresetValue => finite(v) || typeof v === 'string' || typeof v === 'boolean',
    ),
    includeOverlay: a.includeOverlay === true,
    alt: str(a.alt),
    pngBase64: png.startsWith('iVBORw0KGgo') ? 'data:image/png;base64,' + png : '',
  }
}
function normalizeBenchmark(a: Record<string, unknown>): Benchmark {
  return {
    id: str(a.id),
    title: str(a.title, '無題'),
    category: str(a.category),
    headsetId: str(a.headsetId),
    createdAt: str(a.createdAt),
    notes: str(a.notes),
    ...(a.source === 'simulation' || a.source === 'webgl' || a.source === 'engine-audit' || a.source === 'native' ||
      a.source === 'model-audit' || a.source === 'profiler-log'
      ? { source: a.source } : {}),
    ...(a.inputs && typeof a.inputs === 'object' && !Array.isArray(a.inputs)
      ? { inputs: dictionary(a.inputs, (v): v is PresetValue => typeof v === 'string' || typeof v === 'boolean' || finite(v)) } : {}),
    ...metrics(a),
  }
}
function rows<T extends { id: string }>(
  values: unknown,
  kind: string,
  parse: (a: Record<string, unknown>) => T,
): T[] {
  if (!Array.isArray(values)) return []
  const used = new Set<string>()
  const result: T[] = []
  const reserved = new Set(values.map((value) => str(record(value).id)))
  for (const value of values) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const item = parse(record(value))
    let n = result.length
    if (!item.id || used.has(item.id)) {
      do {
        item.id = kind + '-' + ++n
      } while (used.has(item.id) || reserved.has(item.id))
    }
    used.add(item.id)
    result.push(item)
  }
  return result
}
export function normalizePortfolio(data: Partial<PortfolioInput> | Record<string, unknown>) {
  return {
    artifacts: rows(data.artifacts, 'artifact', normalizeArtifact),
    snapshots: rows(data.snapshots, 'snapshot', normalizeSnapshot),
    benchmarks: rows(data.benchmarks, 'benchmark', normalizeBenchmark),
    profile: normalizeProfile(data.profile),
  }
}
