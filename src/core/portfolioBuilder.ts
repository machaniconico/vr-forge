import { normalizePortfolio } from './workspaceData'
import { escapeHtml, markdownCode, markdownText, normalizeDashes } from './content'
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
  createdAt: string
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
export interface Benchmark {
  id: string
  title: string
  category: string
  headsetId: string
  createdAt: string
  beforeMetrics: Record<string, number>
  afterMetrics: Record<string, number>
  notes: string
}

export interface PortfolioInput {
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
const metricsMd = (before: Record<string, number>, after: Record<string, number>) => {
  const rows = entries(before, after)
  return rows.length ? ['| 指標 | Before | After |', '| --- | ---: | ---: |',
    ...rows.map(([name, start, end]) => `| ${md(name)} | ${start} | ${end} |`)].join('\n') : '計測値の登録なし。'
}
const metricsHtml = (before: Record<string, number>, after: Record<string, number>) => {
  const rows = entries(before, after)
  return rows.length ? `<table><thead><tr><th scope="col">指標</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
<tbody>${rows.map(([name, start, end]) => `<tr><th scope="row">${h(name)}</th><td>${start}</td><td>${end}</td></tr>`).join('')}</tbody></table>` : ''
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

function artifactHtml(artifact: PortfolioArtifact, input: PortfolioInput) {
  const demo = safeUrl(artifact.demoVideoUrl)
  const assets = input.snapshots?.filter((snapshot) => artifact.snapshotIds.includes(snapshot.id)).flatMap((snapshot) => {
    const base64 = pngData(snapshot)
    if (!base64) return []
    return [`<figure><img src="data:image/png;base64,${base64}" alt="${h(snapshot.alt)}"><figcaption>${h(snapshot.sceneId)} / ${h(snapshot.headsetId)} / ${h(snapshot.capturedAt)}</figcaption></figure>`]
  }) ?? []
  const reports = input.benchmarks?.filter((result) => artifact.benchmarkIds.includes(result.id)).map((result) =>
    `<h4>${h(result.title)}</h4><p>${h(result.headsetId)} / ${h(result.createdAt)}</p>${metricsHtml(result.beforeMetrics, result.afterMetrics)}<p>${h(result.notes)}</p>`) ?? []
  return `<article><h3>${h(artifact.title)}${artifact.isSample ? ' <small>サンプル</small>' : ''}</h3>
<p>${h(artifact.category)} / ${h(artifact.targetHeadset)}</p><p>${h(artifact.summary)}</p>
<dl><dt>設計意図</dt><dd>${h(artifact.designIntent)}</dd><dt>自作範囲</dt><dd>${h(artifact.selfMadeScope)}</dd>
<dt>外部アセット</dt><dd>${h(artifact.externalAssets)}</dd>
${star(artifact).map(([label, text]) => `<dt>${label}</dt><dd>${h(text)}</dd>`).join('')}</dl>
${metricsHtml(artifact.beforeMetrics, artifact.afterMetrics)}${reports.join('')}${assets.join('')}
${demo ? `<p><a href="${h(demo)}">デモ動画</a></p>` : ''}
${artifact.code ? `<h4>コード <small>${h(artifact.language)}</small></h4><pre><code>${h(artifact.code)}</code></pre>` : ''}</article>`
}

export function buildStandalonePortfolioHtml(input: PortfolioInput): string {
  return renderHtml({ ...input, ...normalizePortfolio(input) })
}

function renderHtml(input: PortfolioInput) {
  const { profile } = input
  const links = [['GitHub', profile.githubUrl], ['X', profile.xUrl], ['Zenn', profile.zennUrl]].flatMap(([label, text]) => {
    const url = safeUrl(text)
    return url ? [`<a href="${h(url)}">${label}</a>`] : []
  })
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>${h(profile.name || 'VR Forge')} | XR ポートフォリオ</title>
<style>
body{margin:0 auto;padding:1.5rem;max-width:900px;color:#15263a;background:#fff;font:16px/1.65 system-ui,sans-serif}
h1,h2,h3,h4{line-height:1.3} p,dd{white-space:pre-wrap;overflow-wrap:anywhere}
article{border-top:1px solid #b7c4cf;padding:1rem 0} article h3 small{font-size:.7em}
dt{font-weight:600} dd{margin:0 0 .55rem} a{color:#075985;margin-right:1rem}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums} th,td{padding:.4rem;text-align:left;border:1px solid #b7c4cf}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#edf3f7;padding:.75rem}
figure{margin:1rem 0} img{max-width:100%;height:auto}
svg{max-width:360px;width:100%;font:13px system-ui,sans-serif} .grid{stroke:#8295a8;fill:none} .skill{stroke:#075985;fill:#38bdf8;fill-opacity:.3}
@media print{@page{margin:15mm}body{margin:0;padding:0;max-width:none;font-size:10pt;color:#000}h1,h2,h3,h4,dt{break-after:avoid}tr,figure,svg{break-inside:avoid}img{max-height:110mm}pre{padding:.4rem;border:1px solid #8295a8}thead{display:table-header-group}}
</style></head><body>
<header><h1>${h(profile.name || 'XR ポートフォリオ')}</h1><p>${h(profile.targetRole)}${profile.focus ? ` / ${h(profile.focus)}` : ''}</p>
<p>${h(profile.bio)}</p>${links.length ? `<nav aria-label="プロフィールリンク">${links.join('')}</nav>` : ''}</header>
<main><section><h2>スキルマトリクス</h2>${radar(input)}</section>
<section><h2>作品</h2>${input.artifacts.map((artifact) => artifactHtml(artifact, input)).join('')}</section></main></body></html>`
}

function artifactSummary(artifact: PortfolioArtifact) {
  const lines = [`## ${md(artifact.title)}${artifact.isSample ? ' (サンプル)' : ''}`, '',
    `- 対応機種　${md(artifact.targetHeadset)}`, `- 概要　${md(artifact.summary)}`, `- 設計意図　${md(artifact.designIntent)}`,
    `- 自作範囲　${md(artifact.selfMadeScope)}`, `- 外部アセット　${md(artifact.externalAssets)}`]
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
      `#### ${md(item.title)}\n\n${md(item.headsetId)} / ${md(item.createdAt)}\n\n${md(item.notes)}\n\n${metricsMd(item.beforeMetrics, item.afterMetrics)}`) ?? [],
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
    const report = `# ${md(result.title)}\n\n${md(result.headsetId)} / ${md(result.createdAt)}\n\n${md(result.notes)}\n\n${metricsMd(result.beforeMetrics, result.afterMetrics)}\n`
    return { id: result.id, file: textFile(path, report) }
  })
  const artifacts: BundleFile[] = []
  const artifactSections = input.artifacts.map((artifact) => {
    const id = uniqueStem(artifact.id || artifact.title, 'artifact', usedArtifacts)
    const extension = Object.hasOwn(extensions, artifact.language.toLowerCase()) ? extensions[artifact.language.toLowerCase()] : 'txt'
    const codePath = `artifacts/${id}.${extension}`
    const reportPath = `reports/${uniqueStem(`artifact-${id}`, 'artifact', usedReports)}.md`
    const assetLinks = assets.filter((asset) => artifact.snapshotIds.includes(asset.id)).map(({ file }) => `- [撮影画像](../${file.relativePath})`)
    const reportLinks = reports.filter((report) => artifact.benchmarkIds.includes(report.id)).map(({ file }) => `- [ベンチマーク](../${file.relativePath})`)
    if (artifact.code) artifacts.push(textFile(codePath, artifact.code))
    artifacts.push(textFile(reportPath, [
      renderInterview({ ...input, artifacts: [artifact] }),
      ...(artifact.code ? [`- [ソースコード](../${codePath})`] : []), ...assetLinks, ...reportLinks,
    ].join('\n')))
    return [artifactSummary(artifact), '', metricsMd(artifact.beforeMetrics, artifact.afterMetrics), '',
      `- [作品レポート](${reportPath})`, ...(artifact.code ? [`- [ソースコード](${codePath})`] : [])].join('\n')
  })
  const { profile } = input
  const readme = [
    `# ${md(profile.name || 'VR Forge')} XR ポートフォリオ`, '', md(profile.bio), '',
    `志望職種　${md(profile.targetRole)}`, '', '[HTML ポートフォリオ](index.html)', '',
    '## 対応機種', '', ...[...new Set(input.artifacts.map((item) => item.targetHeadset).filter(Boolean))].map((name) => `- ${md(name)}`), '',
    '## 起動手順', '', '1. このリポジトリを取得する。', '2. index.html をブラウザで開く。', '',
    ...(profile.setupSteps ? profile.setupSteps.split(/\r?\n/).map((step) => md(step)) : ['作品の実行環境は各作品レポートを確認する。']), '',
    '## 既知の制約', '', md(profile.knownLimitations || '制約の記録なし。'), '',
    '## スキルマトリクス', '', '| トラック | スコア / 100 |', '| --- | ---: |',
    ...skillRows(input).map(({ label, score }) => `| ${label} | ${score} |`), '', ...artifactSections, '',
  ].join('\n')
  return [textFile('README.md', readme), textFile('index.html', renderHtml(input)), ...artifacts, ...reports.map((item) => item.file), ...assets.map((item) => item.file)]
}
