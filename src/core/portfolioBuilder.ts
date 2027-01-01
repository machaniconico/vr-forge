import tokenCss from '../styles/tokens.css?raw'
import { benchmarkSourceLabels } from './benchmarks'
import { frameTimePairs, orderedShots, summarizeMetricDeltas, type MetricDeltaRow } from './portfolioEvidence'
import { normalizePortfolio } from './workspaceData'
import { escapeHtml, markdownCode, markdownText, normalizeDashes } from './content'
import { buildInterviewQaMarkdown, buildInterviewWalkthrough } from './portfolioInterviewQa'
import { TRACKS, type PresetValue, type TrackId } from '../data/curriculum'

export interface PortfolioArtifact {
  id: string
  title: string
  category: string
  targetHeadset: string
  summary: string
  designIntent: string
  selfMadeScope: string
  externalAssets: string
  beforeMetrics: Record<string, number>
  afterMetrics: Record<string, number>
  starProblem: string
  starApproach: string
  starResult: string
  starLearning: string
  code: string
  language: string
  demoVideoUrl: string
  snapshotIds: string[]
  benchmarkIds: string[]
  isSample: boolean
  sampleTemplateId?: string
  portfolioTemplateId?: string
  metricLabels?: readonly string[]
  createdAt: string
  tags?: readonly string[]
  reproduction?: readonly string[]
}

export interface PortfolioProfile {
  name: string
  targetRole: string
  focus: string
  bio: string
  githubUrl: string
  xUrl: string
  zennUrl: string
  setupSteps: string
  knownLimitations: string
}

export interface Snapshot {
  id: string
  pngBase64: string
  sceneId: string
  params: Record<string, PresetValue>
  headsetId: string
  capturedAt: string
  width: number
  height: number
  includeOverlay: boolean
  alt: string
}
export type BenchmarkSource = 'simulation' | 'webgl' | 'engine-audit' | 'native' | 'model-audit' | 'profiler-log'

export interface Benchmark {
  id: string
  title: string
  category: string
  headsetId: string
  createdAt: string
  beforeMetrics: Record<string, number>
  afterMetrics: Record<string, number>
  notes: string
  source?: BenchmarkSource
  inputs?: Record<string, PresetValue>
}

export const portfolioThemes = { graphics: 'グラフィックス', client: 'クライアント', techart: 'テクニカルアート' } as const
export type PortfolioTheme = keyof typeof portfolioThemes

export interface PortfolioInput {
  theme?: PortfolioTheme
  profile: PortfolioProfile
  artifacts: readonly PortfolioArtifact[]
  skills?: readonly { trackId: TrackId; score: number }[]
  snapshots?: readonly Snapshot[]
  benchmarks?: readonly Benchmark[]
}
export interface BundleFile { relativePath: string; content: string; isBase64: boolean }

/** 提出物に含めるか。サンプル作品は明示的に選ばれない限り含めない */
export const isExportIncluded = (artifact: PortfolioArtifact, selection: Readonly<Record<string, boolean>>) =>
  // id が "constructor" などでもプロトタイプ側の値を拾わないよう、自身のキーだけを見る
  Object.hasOwn(selection, artifact.id) ? selection[artifact.id] : !artifact.isSample

export const selectExportArtifacts = (
  artifacts: readonly PortfolioArtifact[],
  selection: Readonly<Record<string, boolean>>,
) => artifacts.filter((artifact) => isExportIncluded(artifact, selection))

const h = escapeHtml
const md = markdownText
const value = (number?: number) => Number.isFinite(number) ? String(number) : '-'
const entries = (before: Record<string, number>, after: Record<string, number>) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])].map((name) => [name, value(before[name]), value(after[name])] as const)
const formatDeltaNumber = (number: number) => {
  if (!Number.isFinite(number)) return '-'
  if (number === 0) return '0'
  if (Number.isSafeInteger(number)) return String(number)
  return Number(number.toPrecision(12)).toString()
}
const formatPercentChange = (number: number) => {
  if (number === 0) return '0.0%'
  const magnitude = Math.abs(number)
  return `${number > 0 ? '+' : '-'}${magnitude < 0.05 ? '<0.1' : magnitude.toFixed(1)}%`
}
const deltaText = (row: MetricDeltaRow | undefined, start: string, end: string) => {
  if (start === '-' || end === '-' || !row) return '-'
  if (row.delta === null) return '計測外'
  if (row.direction === 'unchanged') return row.percentChange === null ? '変化なし' : '変化なし (0.0%)'
  const delta = `${row.delta > 0 ? '+' : ''}${formatDeltaNumber(row.delta)}`
  return row.percentChange === null ? delta : `${delta} (${formatPercentChange(row.percentChange)})`
}
const deduplicateDashKeys = (metrics: Record<string, number>) => {
  const entries: [string, number][] = []
  const entriesByLabel = new Map<string, Map<number, [string, number]>>()
  for (const entry of Object.entries(metrics)) {
    const [key, number] = entry
    if (!Number.isFinite(number)) {
      entries.push(entry)
      continue
    }
    const label = normalizeDashes(key)
    let entriesByValue = entriesByLabel.get(label)
    if (!entriesByValue) {
      entriesByValue = new Map()
      entriesByLabel.set(label, entriesByValue)
    }
    const representative = entriesByValue.get(number)
    if (!representative) {
      entriesByValue.set(number, entry)
      entries.push(entry)
    } else if (key === label || (representative[0] !== label && key < representative[0])) {
      // Replace the key in the group's first output position.
      representative[0] = key
    }
  }
  return Object.fromEntries(entries)
}
const uniqueFiniteDashKeys = (metrics: Record<string, number>) => {
  const labels = new Map<string, string | null>()
  for (const [key, number] of Object.entries(metrics)) {
    if (!Number.isFinite(number)) continue
    const label = normalizeDashes(key)
    const previousKey = labels.get(label)
    if (previousKey === undefined) labels.set(label, key)
    else if (previousKey !== null && metrics[previousKey] !== number) labels.set(label, null)
  }
  return labels
}
const pairDashKeys = (before: Record<string, number>, after: Record<string, number>) => {
  const deduplicatedBefore = deduplicateDashKeys(before)
  const deduplicatedAfter = deduplicateDashKeys(after)
  const beforeLabels = uniqueFiniteDashKeys(deduplicatedBefore)
  const afterLabels = uniqueFiniteDashKeys(deduplicatedAfter)
  const pairedLabels = new Set<string>()
  for (const [label, beforeKey] of beforeLabels) {
    const afterKey = afterLabels.get(label)
    if (beforeKey !== null && afterKey != null) pairedLabels.add(label)
  }
  const remap = (metrics: Record<string, number>, keys: Map<string, string | null>) =>
    Object.fromEntries(Object.entries(metrics).flatMap(([key, number]): [string, number][] => {
      const label = normalizeDashes(key)
      if (!pairedLabels.has(label)) return [[key, number]]
      return keys.get(label) === key ? [[label, number]] : []
    }))
  return { before: remap(deduplicatedBefore, beforeLabels), after: remap(deduplicatedAfter, afterLabels) }
}
const metricRows = (rawBefore: Record<string, number>, rawAfter: Record<string, number>) => {
  const { before, after } = pairDashKeys(rawBefore, rawAfter)
  const deltas = new Map(summarizeMetricDeltas(before, after).map((row) => [row.label, row]))
  return entries(before, after).map(([name, start, end]) =>
    [name, start, end, deltaText(deltas.get(name), start, end)] as const)
}
const metricsMd = (before: Record<string, number>, after: Record<string, number>) => {
  const rows = metricRows(before, after)
  return rows.length ? ['| 指標 | Before | After | 変化 |', '| --- | ---: | ---: | ---: |',
    ...rows.map(([name, start, end, delta]) => `| ${md(name)} | ${start} | ${end} | ${delta} |`)].join('\n') : '計測値の登録なし。'
}
const metricsHtml = (before: Record<string, number>, after: Record<string, number>) => {
  const rows = metricRows(before, after)
  return rows.length ? `<table><thead><tr><th scope="col">指標</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">変化</th></tr></thead>
<tbody>${rows.map(([name, start, end, delta]) => `<tr><th scope="row">${h(name)}</th><td>${start}</td><td>${end}</td><td>${delta}</td></tr>`).join('')}</tbody></table>` : ''
}

function safeUrl(input: string) {
  try {
    const url = new URL(normalizeDashes(input))
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href
  } catch { /* Omit malformed links. */ }
  return undefined
}

function pngData(snapshot: Snapshot) {
  const base64 = snapshot.pngBase64.replace(/^data:image\/png;base64,/, '')
  return base64.startsWith('iVBORw0KGgo') && base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(base64) ? base64 : undefined
}

function skillRows(input: PortfolioInput) {
  return TRACKS.map((track) => {
    const score = input.skills?.find((skill) => skill.trackId === track.id)?.score ?? 0
    return { label: track.shortTitle, score: Number.isFinite(score) ? Math.round(Math.max(0, Math.min(100, score))) : 0 }
  })
}

function radar(input: PortfolioInput) {
  const rows = skillRows(input)
  const point = (index: number, fraction: number) => {
    const angle = Math.PI * index / 3 - Math.PI / 2
    return [(180 + 82 * fraction * Math.cos(angle)).toFixed(2), (125 + 82 * fraction * Math.sin(angle)).toFixed(2)]
  }
  const polygon = (fractions: number[]) => fractions.map((fraction, index) => point(index, fraction).join(',')).join(' ')
  const labels = rows.map(({ label, score }, index) => {
    const [x, y] = point(index, 1.35)
    return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle">${h(label)} ${score}</text>`
  })
  return `<svg role="img" aria-label="${h(rows.map(({ label, score }) => `${label} ${score}`).join('、'))}" viewBox="0 0 360 250">
    ${[0.25, 0.5, 0.75, 1].map((scale) => `<polygon points="${polygon(rows.map(() => scale))}" class="grid"/>`).join('')}
    ${rows.map((_, index) => { const [x, y] = point(index, 1); return `<line x1="180" y1="125" x2="${x}" y2="${y}" class="grid"/>` }).join('')}
    <polygon points="${polygon(rows.map(({ score }) => score / 100))}" class="skill"/>${labels.join('')}</svg>`
}
const star = (artifact: PortfolioArtifact) => [
  ['課題', artifact.starProblem], ['アプローチ', artifact.starApproach],
  ['数値結果', artifact.starResult], ['学び', artifact.starLearning],
] as const


function frameTimeHtml(before: Benchmark['beforeMetrics'], after: Benchmark['afterMetrics']) {
  const rows = frameTimePairs(before, after)
  if (!rows.length) return ''
  const max = Math.max(1, ...rows.flatMap((row) => [row.before, row.after]))
  return `<figure class="frame-comparison"><figcaption>フレームタイム比較（ms）</figcaption>${rows.map(({ label, before, after }) => `
    <div><strong>${h(label)}</strong>
    <svg viewBox="0 0 400 63" role="img" aria-label="Before ${before} ms、After ${after} ms">
      <text x="0" y="20">Before ${before}</text><rect class="bar-before" x="112" y="8" width="${before / max * 285}" height="15"/>
      <text x="0" y="48">After ${after}</text><rect class="bar-after" x="112" y="36" width="${after / max * 285}" height="15"/>
    </svg></div>`).join('')}</figure>`
}
const compareSteps = Array.from({ length: 21 }, (_, i) => i * 5)
const compareRules = compareSteps.map((value, index) =>
  `.image-compare:has(.step-${index}:checked) .compare-after{clip-path:inset(0 ${100 - value}% 0 0)}` +
  `.image-compare:has(.step-${index}:checked) .compare-line{left:${value}%}`).join('')

const compareScript = `document.querySelectorAll('.image-compare').forEach(function (figure) {
  const slider = figure.querySelector('input[type="range"]');
  const reveal = figure.querySelector('.compare-after');
  const divider = figure.querySelector('.compare-line');
  const output = figure.querySelector('output');
  function update() {
    const value = slider.valueAsNumber;
    reveal.style.clipPath = 'inset(0 ' + (100 - value) + '% 0 0)';
    divider.style.left = value + '%';
    output.value = value + '%';
  }
  slider.addEventListener('input', update);
  figure.querySelector('.compare-control').hidden = true;
  slider.closest('label').hidden = false;
  update();
});`

function imageCompare(before: Snapshot, after: Snapshot, index: number) {
  return `<figure class="image-compare">
    <figcaption>Before / After 画像比較</figcaption>
    <div class="compare-images">
      <img class="compare-before" src="data:image/png;base64,${pngData(before)}" alt="Before: ${h(before.alt)}">
      <img class="compare-after" src="data:image/png;base64,${pngData(after)}" alt="After: ${h(after.alt)}">
      <span class="compare-line" aria-hidden="true"></span>
    </div>
    <div class="compare-control" role="group" aria-label="After 画像の表示割合。矢印キーで調整">
      ${compareSteps.map((value, step) => `<label title="After ${value}%"><input type="radio" class="step-${step}" name="compare-${index}" aria-label="After ${value}%"${value === 50 ? ' checked' : ''}><span aria-hidden="true"></span></label>`).join('')}
    </div>
    <div class="compare-labels" aria-hidden="true"><span>Before</span><span>After</span></div>
    <label class="compare-slider" for="compare-range-${index}" hidden>After の表示範囲 <output>50%</output><input id="compare-range-${index}" type="range" min="0" max="100" value="50"></label>
    <details class="compare-side-by-side"><summary>並べて比較（Before / After）</summary><div class="compare-grid">
      <figure><img loading="lazy" src="data:image/png;base64,${pngData(before)}" alt="Before: ${h(before.alt)}"><figcaption>Before</figcaption></figure>
      <figure><img loading="lazy" src="data:image/png;base64,${pngData(after)}" alt="After: ${h(after.alt)}"><figcaption>After</figcaption></figure>
    </div></details>
  </figure>`
}
const sourceLabel = (benchmark: Benchmark) => benchmark.source ? benchmarkSourceLabels[benchmark.source] : '計測元未記録'

function interviewQaHtml(artifact: PortfolioArtifact, theme: PortfolioTheme, benchmarks: readonly Benchmark[]) {
  const walkthrough = buildInterviewWalkthrough(artifact, theme, benchmarks)
  const items = walkthrough.items.map((item, itemIndex) => `<div class="interview-qa-item">
<h5>Q${itemIndex + 1}. ${h(item.question)}</h5>
<p><strong>カテゴリ:</strong> ${h(item.category)}</p>
<p><strong>面接官の意図:</strong> ${h(item.intent)}</p>
<p><strong>回答ドラフト:</strong> ${h(item.answerDraft)}</p>
<p><strong>深掘り質問:</strong> ${h(item.followUp)}</p>
</div>`).join('')
  return `<details class="interview-qa"><summary>面接 Q&A・技術解説</summary>
<p><strong>職種:</strong> ${h(walkthrough.roleLabel)}</p>
<h4>1 分ピッチ</h4><p>${h(walkthrough.pitch1Min)}</p>
<h4>職種別の補足ポイント</h4><p>${h(walkthrough.roleCoaching)}</p>
<h4>想定 Q&A</h4>${items}</details>`
}

function artifactHtml(artifact: PortfolioArtifact, input: PortfolioInput, index: number, theme: PortfolioTheme) {
  const demo = safeUrl(artifact.demoVideoUrl)
  const shots = orderedShots(artifact, input.snapshots ?? []).filter((snapshot) => pngData(snapshot))
  const comparison = shots.length >= 2 ? imageCompare(shots[0], shots[1], index) : ''
  const interview = interviewQaHtml(artifact, theme, input.benchmarks ?? [])
  const assets = shots.map((snapshot) =>
    `<figure><img loading="lazy" src="data:image/png;base64,${pngData(snapshot)}" alt="${h(snapshot.alt)}"><figcaption>${h(snapshot.sceneId)} / ${h(snapshot.headsetId)} / ${h(snapshot.capturedAt)}</figcaption></figure>`)
  const reports = input.benchmarks?.filter((result) => artifact.benchmarkIds.includes(result.id)).map((result) =>
    `<h4>${h(result.title)}</h4><p>${h(result.headsetId)} / ${h(result.createdAt)} / ${sourceLabel(result)}</p>${frameTimeHtml(result.beforeMetrics, result.afterMetrics)}${metricsHtml(result.beforeMetrics, result.afterMetrics)}<p>${h(result.notes)}</p>`) ?? []
  return `<article><h3>${h(artifact.title)}${artifact.isSample ? ' <small>サンプル</small>' : ''}</h3>
<p>${h(artifact.category)} / ${h(artifact.targetHeadset)}</p><p>${h(artifact.summary)}</p>
<dl class="case-context"><dt>設計意図</dt><dd>${h(artifact.designIntent)}</dd><dt>自作範囲</dt><dd>${h(artifact.selfMadeScope)}</dd>
<dt>外部アセット</dt><dd>${h(artifact.externalAssets)}</dd>${artifact.tags?.length ? `<dt>技術タグ</dt><dd>${h(artifact.tags.join("、"))}</dd>` : ""}
</dl>${artifact.reproduction?.length ? `<h4>再現条件</h4><ol>${artifact.reproduction.map((step) => `<li>${h(step)}</li>`).join('')}</ol>` : ''}
<dl class="case-star">${star(artifact).map(([label, text]) => `<dt>${label}</dt><dd>${h(text)}</dd>`).join('')}</dl>
<div class="case-evidence">${frameTimeHtml(artifact.beforeMetrics, artifact.afterMetrics)}${metricsHtml(artifact.beforeMetrics, artifact.afterMetrics)}${reports.join('')}${comparison}${assets.join('')}</div>
${interview}
${demo ? `<p><a href="${h(demo)}">デモ動画</a></p>` : ''}
${artifact.code ? `<h4>コード <small>${h(artifact.language)}</small></h4><pre><code>${h(artifact.code)}</code></pre>` : ''}</article>`
}

export function buildStandalonePortfolioHtml(input: PortfolioInput, { preview = false } = {}): string {
  return renderHtml({ ...input, ...normalizePortfolio(input) }, preview)
}

function resolveTheme(input: PortfolioInput): PortfolioTheme {
  return input.theme && Object.hasOwn(portfolioThemes, input.theme) ? input.theme : 'client'
}

function renderHtml(input: PortfolioInput, preview = false) {
  const { profile } = input
  const theme = resolveTheme(input)
  const enhancedCompare = input.artifacts.some((artifact) => orderedShots(artifact, input.snapshots ?? []).filter(pngData).length >= 2)
  const scriptPolicy = enhancedCompare ? " script-src 'sha256-GyITWHiSmuPmmSSJ+eVeGGEWIYwmbT8oaOcX3uaycmA=';" : ''
  const palette = [...tokenCss.matchAll(/--portfolio-[\w-]+:[^;]+;/g)].map(([declaration]) => declaration).join('')
  const links = [['GitHub', profile.githubUrl], ['X', profile.xUrl], ['Zenn', profile.zennUrl]].flatMap(([label, text]) => {
    const url = safeUrl(text)
    return url ? [`<a href="${h(url)}">${label}</a>`] : []
  })
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none';${scriptPolicy}">
<title>${h(profile.name || 'VR Forge')} | XR ポートフォリオ</title>
<style>
:root{${palette}}
body{margin:0 auto;padding:1.5rem;max-width:900px;color:var(--portfolio-ink);background:var(--portfolio-paper);font:16px/1.65 system-ui,sans-serif;--role:var(--portfolio-client)}
body.graphics{--role:var(--portfolio-graphics)}body.techart{--role:var(--portfolio-techart)}
header{border-top:5px solid var(--role);padding-top:.65rem}
h1,h2,h3,h4{line-height:1.3} p,dd{white-space:pre-wrap;overflow-wrap:anywhere}
article{border-top:1px solid var(--portfolio-rule);padding:1rem 0} article h3 small{font-size:.7em}
dt{font-weight:600} dd{margin:0 0 .55rem} a{color:var(--role);margin-right:1rem}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums} th,td{padding:.4rem;text-align:left;border:1px solid var(--portfolio-rule)}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--portfolio-panel);padding:.75rem}
figure{margin:1rem 0} img{max-width:100%;height:auto} figcaption{font-weight:600}
svg{max-width:400px;width:100%;font:13px system-ui,sans-serif;display:block} .grid{stroke:var(--portfolio-rule);fill:none} .skill{stroke:var(--role);fill:var(--role);fill-opacity:.24}
.bar-before{fill:var(--portfolio-before)} .bar-after{fill:var(--role)}
.compare-images{position:relative;display:grid;background:var(--portfolio-panel);aspect-ratio:16/9;overflow:hidden}
.compare-images img{grid-area:1/1;width:100%;height:100%;min-height:0;object-fit:contain;background:var(--portfolio-panel)}
.compare-after{clip-path:inset(0 50% 0 0)}.compare-line{position:absolute;inset:0 auto 0 50%;width:2px;background:var(--role)}
.compare-control{display:grid;grid-template-columns:repeat(21,minmax(0,1fr));min-height:44px}
.compare-control label{display:grid;place-items:center;position:relative;cursor:pointer}
.compare-control input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.compare-control span{width:100%;height:4px;background:var(--portfolio-before)}
.compare-control input:checked+span{height:16px;max-width:10px;border-radius:4px;background:var(--role)}
.compare-control input:focus-visible+span{outline:2px solid var(--role);outline-offset:4px}
.compare-labels{display:flex;justify-content:space-between;font-size:.875rem}
.compare-slider{display:grid;grid-template-columns:1fr auto;align-items:center}
.compare-slider input{grid-column:1/-1;width:100%;min-height:44px;accent-color:var(--role)}
.compare-slider[hidden],.compare-control[hidden]{display:none}
.compare-side-by-side{margin:.75rem 0 0}.compare-side-by-side summary{cursor:pointer;font-weight:600}
.compare-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}
.compare-grid figure{margin:0}.compare-grid figcaption{font-size:.875rem}
.interview-qa{margin:1rem 0;border-top:1px solid var(--portfolio-rule);padding-top:.5rem}
.interview-qa summary{cursor:pointer;font-weight:600}
${compareRules}
@media(min-width:680px){.graphics .frame-comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem 1rem}.graphics .frame-comparison figcaption{grid-column:1/-1}.techart .case-context{display:grid;grid-template-columns:9rem 1fr;gap:.35rem}.techart article>figure{max-width:760px}}
@media print{@page{margin:15mm}body{margin:0;padding:0;max-width:none;font-size:10pt}h1,h2,h3,h4,dt{break-after:avoid}tr,figure,svg{break-inside:avoid}img{max-height:110mm}pre{padding:.4rem;border:1px solid var(--portfolio-rule)}thead{display:table-header-group}.image-compare>.compare-images,.image-compare>.compare-control,.image-compare>.compare-labels,.image-compare>.compare-slider{display:none}.compare-side-by-side>summary{display:none}}
</style></head><body class="${theme}">
<header><h1>${h(profile.name || 'XR ポートフォリオ')}</h1><p>${h(profile.targetRole)}${profile.focus ? ` / ${h(profile.focus)}` : ''}</p>
<p>${h(profile.bio)}</p>${links.length ? `<nav aria-label="プロフィールリンク">${links.join('')}</nav>` : ''}</header>
<main><section><h2>スキルマトリクス</h2>${radar(input)}</section>
<section><h2>作品</h2>${preview && !input.artifacts.length ? '<p><small>「マイ作品」で提出する作品にチェックを入れると、ここに表示されます。</small></p>' : ''}${input.artifacts.map((artifact, index) => artifactHtml(artifact, input, index, theme)).join('')}</section>
${profile.setupSteps ? `<section><h2>起動手順</h2><p>${h(profile.setupSteps)}</p></section>` : ''}
${profile.knownLimitations ? `<section><h2>既知の制約</h2><p>${h(profile.knownLimitations)}</p></section>` : ''}
</main>${enhancedCompare ? `<script>${compareScript}</script>` : ''}</body></html>`
}

function artifactSummary(artifact: PortfolioArtifact) {
  const lines = [`## ${md(artifact.title)}${artifact.isSample ? ' (サンプル)' : ''}`, '',
    `- 対応機種　${md(artifact.targetHeadset)}`, `- 概要　${md(artifact.summary)}`, `- 設計意図　${md(artifact.designIntent)}`,
    `- 自作範囲　${md(artifact.selfMadeScope)}`, `- 外部アセット　${md(artifact.externalAssets)}`]
  if (artifact.tags?.length) lines.push(`- 技術タグ　${md(artifact.tags.join('、'))}`)
  if (artifact.reproduction?.length) lines.push('', '### 再現条件', '', ...artifact.reproduction.map((step, i) => `${i + 1}. ${md(step)}`))
  const demo = safeUrl(artifact.demoVideoUrl)
  if (demo) lines.push(`- デモ動画　<${demo}>`)
  return lines.join('\n')
}
export function buildInterviewSummaryMarkdown(input: PortfolioInput): string {
  return renderInterview({ ...input, ...normalizePortfolio(input) })
}

function renderInterview(input: PortfolioInput) {
  const sections = input.artifacts.map((artifact) => [
    artifactSummary(artifact), ...star(artifact).map(([label, text]) => `### ${label}\n\n${md(text)}`),
    `### 検証データ\n\n${metricsMd(artifact.beforeMetrics, artifact.afterMetrics)}`,
    ...input.benchmarks?.filter((item) => artifact.benchmarkIds.includes(item.id)).map((item) =>
      `#### ${md(item.title)}\n\n${md(item.headsetId)} / ${md(item.createdAt)} / ${sourceLabel(item)}\n\n${md(item.notes)}\n\n${metricsMd(item.beforeMetrics, item.afterMetrics)}`) ?? [],
    ...(artifact.code ? [`### 実装抜粋\n\n${markdownCode(artifact.code, artifact.language)}`] : []),
  ].join('\n\n'))
  return normalizeDashes([`# ${md(input.profile.name || 'XR 技術ポートフォリオ')} 技術面接・記事下書き`,
    `志望職種　${md(input.profile.targetRole)}`, ...sections].join('\n\n') + '\n')
}

const extensions: Readonly<Record<string, string>> = {
  csharp: 'cs', 'c#': 'cs', cs: 'cs', cpp: 'cpp', 'c++': 'cpp', hlsl: 'hlsl', shader: 'shader', python: 'py', py: 'py',
  javascript: 'js', js: 'js', typescript: 'ts', ts: 'ts', json: 'json', ini: 'ini', rust: 'rs', markdown: 'md', html: 'html',
}
function uniqueStem(input: string, fallback: string, used: Set<string>) {
  const base = input.normalize('NFKC').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 72) || fallback
  const safe = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(base) ? `vr-${base}` : base
  let stem = safe
  for (let suffix = 2; used.has(stem); suffix += 1) stem = `${safe}-${suffix}`
  used.add(stem)
  return stem
}
const textFile = (relativePath: string, content: string): BundleFile => ({ relativePath, content: normalizeDashes(content), isBase64: false })

export function buildGithubPortfolioBundle(input: PortfolioInput): BundleFile[] {
  input = { ...input, ...normalizePortfolio(input) }
  const usedArtifacts = new Set<string>()
  const usedReports = new Set<string>()
  const usedAssets = new Set<string>()
  const assets = (input.snapshots ?? []).flatMap((snapshot) => {
    const content = pngData(snapshot)
    return content ? [{ id: snapshot.id, file: { relativePath: `assets/${uniqueStem(snapshot.id, 'snapshot', usedAssets)}.png`, content, isBase64: true } }] : []
  })
  const reports = (input.benchmarks ?? []).map((result) => {
    const path = `reports/${uniqueStem(result.id, 'benchmark', usedReports)}.md`
    const report = `# ${md(result.title)}\n\n${md(result.headsetId)} / ${md(result.createdAt)} / ${sourceLabel(result)}\n\n${md(result.notes)}\n\n${metricsMd(result.beforeMetrics, result.afterMetrics)}\n`
    const data = result.source === 'simulation' && result.inputs?.sample === true
      ? textFile(path.replace(/\.md$/, '.json'), JSON.stringify(result, null, 2) + '\n')
      : undefined
    return { id: result.id, file: textFile(path, report), data }
  })
  const artifacts: BundleFile[] = []
  const artifactSections = input.artifacts.map((artifact) => {
    const id = uniqueStem(artifact.id || artifact.title, 'artifact', usedArtifacts)
    const extension = Object.hasOwn(extensions, artifact.language.toLowerCase()) ? extensions[artifact.language.toLowerCase()] : 'txt'
    const codePath = `artifacts/${id}.${extension}`
    const reportPath = `reports/${uniqueStem(`artifact-${id}`, 'artifact', usedReports)}.md`
    const assetLinks = artifact.snapshotIds.flatMap((id) => {
      const asset = assets.find((asset) => asset.id === id)
      return asset ? [`- [添付画像](../${asset.file.relativePath})`] : []
    })
    const reportLinks = reports.filter((report) => artifact.benchmarkIds.includes(report.id)).flatMap(({ file, data }) => [
      `- [ベンチマーク](../${file.relativePath})`,
      ...(data ? [`- [模擬ベンチマーク JSON](../${data.relativePath})`] : []),
    ])
    if (artifact.code) artifacts.push(textFile(codePath, artifact.code))
    artifacts.push(textFile(reportPath, [
      renderInterview({ ...input, artifacts: [artifact] }),
      ...(artifact.code ? [`- [ソースコード](../${codePath})`] : []), ...assetLinks, ...reportLinks,
    ].join('\n')))
    return [artifactSummary(artifact), '', metricsMd(artifact.beforeMetrics, artifact.afterMetrics), '',
      `- [作品レポート](${reportPath})`, ...(artifact.code ? [`- [ソースコード](${codePath})`] : [])].join('\n')
  })
  const { profile } = input
  const theme = resolveTheme(input)
  const readme = [
    `# ${md(profile.name || 'VR Forge')} XR ポートフォリオ`, '', md(profile.bio), '',
    `志望職種　${md(profile.targetRole)}`, '', '[HTML ポートフォリオ](index.html)', '',
    ...(input.artifacts.length ? ['[面接 Q&A・技術解説](INTERVIEW_QA.md)', ''] : []),
    '## 対応機種', '', ...[...new Set(input.artifacts.map((item) => item.targetHeadset).filter(Boolean))].map((name) => `- ${md(name)}`), '',
    '## 起動手順', '', '1. このリポジトリを取得する。', '2. index.html をブラウザで開く。', '',
    ...(profile.setupSteps ? profile.setupSteps.split(/\r?\n/).map((step) => md(step)) : ['作品の実行環境は各作品レポートを確認する。']), '',
    '## 既知の制約', '', md(profile.knownLimitations || '制約の記録なし。'), '',
    '## スキルマトリクス', '', '| トラック | スコア / 100 |', '| --- | ---: |',
    ...skillRows(input).map(({ label, score }) => `| ${label} | ${score} |`), '', ...artifactSections, '',
  ].join('\n')
  const interviewQa = input.artifacts.length
    ? textFile('INTERVIEW_QA.md', input.artifacts.map((artifact) =>
        buildInterviewQaMarkdown(artifact, buildInterviewWalkthrough(artifact, theme, input.benchmarks ?? []))).join('\n---\n\n'))
    : undefined
  return [textFile('README.md', readme), textFile('index.html', renderHtml(input)), ...(interviewQa ? [interviewQa] : []), ...artifacts, ...reports.flatMap(({ file, data }) => data ? [file, data] : [file]), ...assets.map((item) => item.file)]
}
