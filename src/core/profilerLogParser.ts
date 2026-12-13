const MAX_ROWS = 200_000
export const MAX_PROFILER_BYTES = 32 * 1024 ** 2
type Metric = 'frame' | 'gpu' | 'cpu' | 'fps'
export interface ProfilerLog {
  filename: string
  metric: Metric
  samplesMs: number[]
  skippedRows: number
}

const priority: readonly Metric[] = ['frame', 'gpu', 'cpu', 'fps']
const normalizeLabel = (label: string) => label.trim().toLowerCase().replace(/[µμ]/g, 'u').replace(/[^a-z0-9]+/g, ' ').trim()
function field(label: string) {
  const name = normalizeLabel(label.replace(/([a-z0-9])([A-Z])/g, '$1 $2'))
  const normalized = name.replace(/\b(frames? per second|frames? s)\b/, 'fps')
  const metric: Metric | undefined = /\b(fps|frame rate|framerate)\b/.test(normalized) ? 'fps'
    : /\bgpu\b/.test(name) && /\b(time|duration|ms|us|s)\b/.test(name) ? 'gpu'
      : /\bcpu\b/.test(name) && /\b(time|duration|ms|us|s)\b/.test(name) ? 'cpu'
        : /^(?:(?:app(?:lication)? |total )?frame ?(?:time|duration|interval)|delta ?time|elapsed(?: time)?|duration|milliseconds|ms|us|seconds|s)(?: |$)/.test(name) ? 'frame' : undefined
  const factor = /\b(us|usec|microseconds?)\b/.test(name) ? 0.001 : /\b(s|sec|seconds?)\b/.test(name) ? 1000 : 1
  return { metric, factor }
}

function numberOf(value: unknown) {
  if (typeof value === 'number') return value
  if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return NaN
  return Number(value)
}

function columns(line: string, delimiter: string): string[] | undefined {
  const result: string[] = []
  let value = '', quoted = false, closed = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch !== '"') value += ch
      else if (line[i + 1] === '"') { value += '"'; i++ }
      else { quoted = false; closed = true }
    } else if (ch === delimiter) {
      result.push(value.trim())
      value = ''
      closed = false
    } else if (ch === '"') {
      if (value.trim() || closed) return undefined
      quoted = true
      value = ''
    } else if (!closed || ch === ' ') value += ch
    else return undefined
  }
  if (quoted) return undefined
  result.push(value.trim())
  return result
}

function choose(names: string[]) {
  const fields = names.map(field)
  for (const metric of priority) {
    const index = fields.findIndex(item => item.metric === metric)
    if (index !== -1) return { index, metric, factor: fields[index].factor }
  }
  const generic = names.findIndex(name => /^time (?:ms|s|us|seconds?|milliseconds?|microseconds?)$/.test(normalizeLabel(name)))
  if (generic >= 0) return { index: generic, metric: 'frame' as const, factor: fields[generic].factor }
}

export function parseProfilerLog(text: string, filename = 'プロファイラログ'): ProfilerLog {
  if (text.length > MAX_PROFILER_BYTES) throw new Error('ログは 32 MiB 以下にしてください。')
  const data = text.replace(/^\uFEFF/, '')
  const trimmed = data.trim()
  if (!trimmed) throw new Error('ログが空です。')
  const samplesMs: number[] = []
  let skippedRows = 0
  let metric: Metric = 'frame'
  function add(input: unknown, factor: number) {
    const num = numberOf(input)
    const ms = metric === 'fps' ? 1000 / num : num * factor
    if (Number.isFinite(ms) && ms >= 1e-9 && ms <= Number.MAX_SAFE_INTEGER) samplesMs.push(ms)
    else skippedRows++
  }
  if (trimmed.startsWith('[') || trimmed.startsWith('{') || /\.json$/i.test(filename)) {
    let rows: unknown
    try { rows = JSON.parse(trimmed) } catch { throw new Error('JSON の形式が無効です。') }
    if (!Array.isArray(rows)) throw new Error('JSON は配列で指定してください。')
    if (rows.length > MAX_ROWS) throw new Error('ログは 200,000 行以下にしてください。')
    const keys = new Map<Metric, { key: string; factor: number }>()
    const objectRows = rows.some(row => row !== null && typeof row === 'object' && !Array.isArray(row))
    if (objectRows) {
      for (const row of rows) {
        if (!row || typeof row !== 'object' || Array.isArray(row)) continue
        for (const key of Object.keys(row)) {
          const item = field(key)
          if (item.metric && !keys.has(item.metric)) keys.set(item.metric, { key, factor: item.factor })
        }
        if (keys.has('frame')) break
      }
      const selected = priority.find(item => keys.has(item))
      if (!selected) throw new Error('JSON にフレーム時間、GPU 時間、CPU 時間、FPS のフィールドがありません。')
      metric = selected
      const { key, factor } = keys.get(selected)!
      for (const row of rows) add(row && typeof row === 'object' && Object.hasOwn(row, key) ? row[key] : undefined, factor)
    } else for (const row of rows) add(row, 1)
  } else {
    const lines = data.replace(/(?:\r\n|\n|\r)$/, '').split(/\r\n|\n|\r/, MAX_ROWS + 2)
    if (lines.length > MAX_ROWS + 1) throw new Error('ログは 200,000 行以下にしてください。')
    let header: { line: number; delimiter: string; index: number; metric: Metric; factor: number; width: number } | undefined
    for (let line = 0; line < Math.min(lines.length, 32) && !header; line++) {
      for (const delimiter of [',', '\t']) {
        const cells = columns(lines[line], delimiter)
        const selected = cells && choose(cells)
        if (selected && cells && (!lines[line].includes('\t') || delimiter === '\t' || cells.length > 1)) {
          header = { line, delimiter, ...selected, width: cells.length }
          break
        }
      }
    }
    if (!header && !lines.some(line => Number.isFinite(numberOf(line)))) {
      throw new Error('フレーム時間、GPU 時間、CPU 時間、FPS の列が見つかりません。')
    }
    const start = header ? header.line + 1 : 0
    if (lines.length - start > MAX_ROWS) throw new Error('ログは 200,000 行以下にしてください。')
    metric = header?.metric ?? 'frame'
    for (let i = start; i < lines.length; i++) {
      if (header) {
        const row = columns(lines[i], header.delimiter)
        add(row?.length === header.width ? row[header.index] : undefined, header.factor)
      } else add(lines[i], 1)
    }
  }
  if (!samplesMs.length) throw new Error('有効な計測値がありません。')
  return { filename, metric, samplesMs, skippedRows }
}

export function summarizeFrameTimes(samplesMs: readonly number[], targetHz: number) {
  const budgetMs = 1000 / targetHz
  if (!Number.isFinite(budgetMs) || budgetMs <= 0 || !Number.isFinite(targetHz)) throw new RangeError('目標 Hz が無効です。')
  if (samplesMs.length > MAX_ROWS) throw new RangeError('ログは 200,000 行以下にしてください。')
  const sorted = samplesMs.filter(ms => Number.isFinite(ms) && ms >= 1e-9 && ms <= Number.MAX_SAFE_INTEGER)
  sorted.sort((a, b) => a - b)
  const count = sorted.length
  if (!count) throw new RangeError('有効な計測値がありません。')
  const quantile = (p: number) => {
    const index = (count - 1) * p, lower = Math.floor(index)
    return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower)
  }
  let sum = 0, misses = 0, spikeCount = 0
  for (const ms of sorted) {
    sum += ms
    if (ms > budgetMs) misses++
    if (ms > budgetMs * 1.25) spikeCount++
  }
  return { count, meanMs: sum / count, p50Ms: quantile(0.5), p95Ms: quantile(0.95), p99Ms: quantile(0.99),
    maxMs: sorted[count - 1], budgetMs, missRatePct: misses / count * 100, spikeCount }
}

export function compareProfilerLogs(before: ProfilerLog, after: ProfilerLog, targetHz: number) {
  const b = summarizeFrameTimes(before.samplesMs, targetHz)
  const a = summarizeFrameTimes(after.samplesMs, targetHz)
  const reduction = (key: 'meanMs' | 'p50Ms' | 'p95Ms' | 'p99Ms' | 'maxMs') => {
    const ms = b[key] - a[key]
    return { ms, pct: ms / b[key] * 100 }
  }
  return { before: b, after: a, reductions: { meanMs: reduction('meanMs'), p50Ms: reduction('p50Ms'),
    p95Ms: reduction('p95Ms'), p99Ms: reduction('p99Ms'), maxMs: reduction('maxMs') },
    missRateReductionPctPoints: b.missRatePct - a.missRatePct, beforePass: b.p95Ms <= b.budgetMs,
    afterPass: a.p95Ms <= a.budgetMs, comparable: before.metric === after.metric ||
      (['frame', 'fps'].includes(before.metric) && ['frame', 'fps'].includes(after.metric)) }
}

export const profilerSamples = Object.fromEntries((['before', 'after'] as const).map(side => {
  const before = side === 'before'
  const rows = Array.from({ length: 360 }, (_, i) => {
    const jitter = Math.sin(i * 0.37) * 0.49 + Math.cos(i * 1.17) * 0.35
    const sceneLoad = i > 115 && i < 235 ? 0.8 : 0
    const spike = i % (before ? 41 : 101) === 23 ? (before ? 7.5 : 2.4) : 0
    const frame = (before ? 12.4 : 7.2) + jitter + sceneLoad + spike
    return [i, frame.toFixed(3), (frame * 0.86).toFixed(3), Math.min(90, 1000 / frame).toFixed(2)].join(',')
  })
  return [side, ['frame,frame_time_ms,app_gpu_time_ms,fps', ...rows].join('\n')]
})) as Record<'before' | 'after', string>
