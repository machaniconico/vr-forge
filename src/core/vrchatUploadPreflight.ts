import type { DeepLink } from '../data/curriculumIndex'
import { markdownText } from './content'

export type VrchatPreflightProfile = 'pc-avatar' | 'cross-avatar' | 'fallback-avatar' | 'cross-world'
export type PreflightSeverity = 'pass' | 'warn' | 'fail'
export type VrchatPreflightStatus = 'ready' | 'ready-with-warnings' | 'blocked'

export interface VrchatUploadPreflightMetrics {
  downloadSizeMb: number
  uncompressedSizeMb: number
  triangles: number
  materials: number
  textureMemoryMb: number
  syncedBits: number
  physBoneComponents: number
  physBoneColliders: number
  rankedContacts: number
  audioSources: number
  realtimeLights: number
  shaderWarnings: number
}

export interface VrchatUploadPreflightFlags {
  blueprintIdVerified: boolean
  thumbnailSet: boolean
  writeDefaultsConsistent: boolean
  androidBuildTargetReady: boolean
  questShaderCompatible: boolean
  sdkVersionCurrent: boolean
  occlusionBaked: boolean
}

export interface VrchatUploadPreflightInput {
  targetName: string
  profile: VrchatPreflightProfile
  metrics: VrchatUploadPreflightMetrics
  flags: VrchatUploadPreflightFlags
}

export interface VrchatPreflightCheck {
  id: string
  category: string
  title: string
  status: PreflightSeverity
  detail: string
  actionHint: string
  toolLink?: DeepLink
}

export interface VrchatPreflightReport {
  targetName: string
  profile: VrchatPreflightProfile
  status: VrchatPreflightStatus
  readyScore: number
  summary: { pass: number; warn: number; fail: number }
  checks: VrchatPreflightCheck[]
  errors: string[]
}

export const VRCHAT_PREFLIGHT_PROFILES: readonly VrchatPreflightProfile[] = [
  'pc-avatar', 'cross-avatar', 'fallback-avatar', 'cross-world',
]

export const VRCHAT_PREFLIGHT_PROFILE_LABELS: Readonly<Record<VrchatPreflightProfile, string>> = {
  'pc-avatar': 'PC アバター',
  'cross-avatar': 'クロスプラットフォームアバター（PC + Quest）',
  'fallback-avatar': 'Fallback 対応アバター（Quest Good 以上）',
  'cross-world': 'クロスプラットフォームワールド（PC + Quest）',
}

export const VRCHAT_PREFLIGHT_STATUS_LABELS: Readonly<Record<VrchatPreflightStatus, string>> = {
  ready: '公開可能',
  'ready-with-warnings': '注意あり',
  blocked: '公開ブロック',
}

export const VRCHAT_PREFLIGHT_SEVERITY_LABELS: Readonly<Record<PreflightSeverity, string>> = {
  pass: '合格',
  warn: '注意',
  fail: '不合格',
}

const METRIC_KEYS = [
  'downloadSizeMb', 'uncompressedSizeMb', 'triangles', 'materials', 'textureMemoryMb', 'syncedBits',
  'physBoneComponents', 'physBoneColliders', 'rankedContacts', 'audioSources', 'realtimeLights', 'shaderWarnings',
] as const
type MetricKey = typeof METRIC_KEYS[number]

const METRIC_LABELS: Readonly<Record<MetricKey, string>> = {
  downloadSizeMb: 'ダウンロード容量 (MB)',
  uncompressedSizeMb: '非圧縮容量 (MB)',
  triangles: '三角形数',
  materials: 'マテリアル数',
  textureMemoryMb: 'テクスチャメモリ (MB)',
  syncedBits: '同期パラメーター (Synced Bits)',
  physBoneComponents: 'PhysBone コンポーネント数',
  physBoneColliders: 'PhysBone コライダー数',
  rankedContacts: 'Ranked Contacts 数',
  audioSources: 'Audio Sources 数',
  realtimeLights: 'リアルタイムライト数',
  shaderWarnings: 'シェーダー警告数',
}

const FLAG_KEYS = [
  'blueprintIdVerified', 'thumbnailSet', 'writeDefaultsConsistent', 'androidBuildTargetReady',
  'questShaderCompatible', 'sdkVersionCurrent', 'occlusionBaked',
] as const
type FlagKey = typeof FLAG_KEYS[number]

const allFlags: VrchatUploadPreflightFlags = {
  blueprintIdVerified: true,
  thumbnailSet: true,
  writeDefaultsConsistent: true,
  androidBuildTargetReady: true,
  questShaderCompatible: true,
  sdkVersionCurrent: true,
  occlusionBaked: true,
}

const metricSet = (overrides: Partial<VrchatUploadPreflightMetrics>): VrchatUploadPreflightMetrics => ({
  downloadSizeMb: 0,
  uncompressedSizeMb: 0,
  triangles: 0,
  materials: 0,
  textureMemoryMb: 0,
  syncedBits: 0,
  physBoneComponents: 0,
  physBoneColliders: 0,
  rankedContacts: 0,
  audioSources: 0,
  realtimeLights: 0,
  shaderWarnings: 0,
  ...overrides,
})

export const VRCHAT_PREFLIGHT_PRESETS: readonly (VrchatUploadPreflightInput & { id: string; name: string })[] = [
  {
    id: 'pc-avatar-standard',
    name: 'PC アバター（標準構成）',
    targetName: 'ForgeAvatar_PC',
    profile: 'pc-avatar',
    metrics: metricSet({
      downloadSizeMb: 80, uncompressedSizeMb: 220, triangles: 65000, materials: 8,
      textureMemoryMb: 180, syncedBits: 160, physBoneComponents: 6, physBoneColliders: 4,
      rankedContacts: 4, audioSources: 1, realtimeLights: 0, shaderWarnings: 0,
    }),
    flags: { ...allFlags },
  },
  {
    id: 'cross-avatar-quest',
    name: 'クロスプラットフォームアバター（Quest 対応）',
    targetName: 'ForgeAvatar_Cross',
    profile: 'cross-avatar',
    metrics: metricSet({
      downloadSizeMb: 8, uncompressedSizeMb: 30, triangles: 9000, materials: 2,
      textureMemoryMb: 16, syncedBits: 180, physBoneComponents: 4, physBoneColliders: 2,
      rankedContacts: 4, audioSources: 0, realtimeLights: 0, shaderWarnings: 0,
    }),
    flags: { ...allFlags },
  },
  {
    id: 'fallback-avatar-quest',
    name: 'Fallback 対応アバター（Quest Good 以上）',
    targetName: 'ForgeAvatar_Fallback',
    profile: 'fallback-avatar',
    metrics: metricSet({
      downloadSizeMb: 9, uncompressedSizeMb: 35, triangles: 9500, materials: 1,
      textureMemoryMb: 16, syncedBits: 160, physBoneComponents: 0, physBoneColliders: 0,
      rankedContacts: 0, audioSources: 0, realtimeLights: 0, shaderWarnings: 0,
    }),
    flags: { ...allFlags },
  },
  {
    id: 'cross-world-quest',
    name: 'クロスプラットフォームワールド（Quest 対応）',
    targetName: 'ForgeWorld_Cross',
    profile: 'cross-world',
    metrics: metricSet({
      downloadSizeMb: 80, uncompressedSizeMb: 300, triangles: 45000, materials: 24,
      textureMemoryMb: 200, syncedBits: 0, physBoneComponents: 0, physBoneColliders: 0,
      rankedContacts: 0, audioSources: 2, realtimeLights: 1, shaderWarnings: 0,
    }),
    flags: { ...allFlags },
  },
]

const links = {
  modelAudit: { targetTab: 'lab', presetParams: { sceneId: 'model-audit' } },
  vrchatAssets: { targetTab: 'studio', presetParams: { panel: 'vrchat-assets' } },
  physBone: { targetTab: 'calculators', presetParams: { panel: 'physbone-budget' } },
  render: { targetTab: 'calculators', presetParams: { panel: 'world-render-budget' } },
  lighting: { targetTab: 'calculators', presetParams: { panel: 'world-lighting-budget' } },
} satisfies Record<string, DeepLink>

const numberText = (value: number) =>
  Number.isFinite(value) ? (Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))) : '-'
const mbText = (value: number) => numberText(value) + ' MB'

export function evaluateVrchatUploadPreflight(input: VrchatUploadPreflightInput): VrchatPreflightReport {
  const errors: string[] = []
  const source = (input && typeof input === 'object' ? input : {}) as Partial<VrchatUploadPreflightInput>
  const targetName = typeof source.targetName === 'string' ? source.targetName.trim() : ''
  if (!targetName) errors.push('対象名を入力してください')

  const profile = VRCHAT_PREFLIGHT_PROFILES.includes(source.profile as VrchatPreflightProfile)
    ? source.profile as VrchatPreflightProfile
    : 'pc-avatar'
  if (!VRCHAT_PREFLIGHT_PROFILES.includes(source.profile as VrchatPreflightProfile)) {
    errors.push('プロファイルが不正です')
  }

  const rawMetrics = (source.metrics && typeof source.metrics === 'object'
    ? source.metrics : {}) as Record<string, unknown>
  const metrics = metricSet({})
  const invalid = new Set<MetricKey>()
  for (const key of METRIC_KEYS) {
    const value = rawMetrics[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      errors.push(METRIC_LABELS[key] + ' は 0 以上の有限数で入力してください')
      invalid.add(key)
      metrics[key] = 0
    } else metrics[key] = value
  }

  const rawFlags = (source.flags && typeof source.flags === 'object'
    ? source.flags : {}) as Record<string, unknown>
  const flags = Object.fromEntries(FLAG_KEYS.map((key) => [key, rawFlags[key] === true])) as unknown as VrchatUploadPreflightFlags

  const checks: VrchatPreflightCheck[] = []
  const pushCheck = (
    id: string, category: string, title: string, status: PreflightSeverity,
    detail: string, actionHint: string, toolLink?: DeepLink,
  ) => {
    checks.push({ id, category, title, status, detail, actionHint, ...(toolLink ? { toolLink } : {}) })
  }

  const numericCheck = (
    key: MetricKey, id: string, category: string, title: string,
    actionHint: string, toolLink: DeepLink,
    judge: (value: number) => { status: PreflightSeverity; detail: string },
  ) => {
    if (invalid.has(key)) {
      pushCheck(id, category, title, 'fail',
        METRIC_LABELS[key] + ' が不正です。0 以上の有限数を入力してください。', actionHint, toolLink)
      return
    }
    const result = judge(metrics[key])
    pushCheck(id, category, title, result.status, result.detail, actionHint, toolLink)
  }

  const sharedFlag = (id: string, title: string, value: boolean, hint: string, toolLink: DeepLink) => {
    pushCheck(id, '公開前', title, value ? 'pass' : 'fail',
      value ? '確認済みです。' : '未確認です。公開前に必ず確認してください。', hint, toolLink)
  }

  const avatar = profile !== 'cross-world'
  const questAvatar = profile === 'cross-avatar' || profile === 'fallback-avatar'
  const questProfile = profile !== 'pc-avatar'

  if (profile === 'pc-avatar') {
    numericCheck('downloadSizeMb', 'download-size', '容量', 'ダウンロード容量',
      '不要なアセットや高解像度テクスチャを見直し、100 MB 以内を目指してください。', links.vrchatAssets, value => ({
        status: value > 200 ? 'fail' : value > 100 ? 'warn' : 'pass',
        detail: 'Download ' + mbText(value) + ' / 上限 200 MB（100 MB 超過で注意）',
      }))
    numericCheck('uncompressedSizeMb', 'uncompressed-size', '容量', '非圧縮容量',
      'テクスチャとメッシュを圧縮・削減し、500 MB 以内に収めてください。', links.vrchatAssets, value => ({
        status: value > 500 ? 'fail' : 'pass',
        detail: '非圧縮 ' + mbText(value) + ' / 上限 500 MB',
      }))
  } else if (profile === 'cross-avatar') {
    numericCheck('downloadSizeMb', 'download-size', '容量', 'Quest ダウンロード容量',
      'Quest 版アセットを削減し、10 MB 以内に収めてください。', links.vrchatAssets, value => ({
        status: value > 10 ? 'fail' : 'pass',
        detail: 'Quest Download ' + mbText(value) + ' / 上限 10 MB',
      }))
    numericCheck('uncompressedSizeMb', 'uncompressed-size', '容量', 'Quest 非圧縮容量',
      'Quest 用テクスチャとメッシュを圧縮・削減し、40 MB 以内に収めてください。', links.vrchatAssets, value => ({
        status: value > 40 ? 'fail' : 'pass',
        detail: 'Quest 非圧縮 ' + mbText(value) + ' / 上限 40 MB',
      }))
  } else if (profile === 'fallback-avatar') {
    numericCheck('downloadSizeMb', 'download-size', '容量', 'Quest ダウンロード容量',
      'Fallback 条件を満たすよう、Quest 版アセットを 10 MB 以内に削減してください。', links.vrchatAssets, value => ({
        status: value > 10 ? 'fail' : 'pass',
        detail: 'Quest Download ' + mbText(value) + ' / 上限 10 MB',
      }))
    numericCheck('uncompressedSizeMb', 'uncompressed-size', '容量', 'Quest 非圧縮容量',
      'Fallback 条件を満たすよう、Quest 版アセットを 40 MB 以内に削減してください。', links.vrchatAssets, value => ({
        status: value > 40 ? 'fail' : 'pass',
        detail: 'Quest 非圧縮 ' + mbText(value) + ' / 上限 40 MB',
      }))
    numericCheck('triangles', 'triangles', 'モデル', '三角形数（Quest Good）',
      'ポリゴンを削減し、10,000 三角形以内に収めてください。', links.modelAudit, value => ({
        status: value > 10000 ? 'fail' : 'pass',
        detail: numberText(value) + ' tris / 上限 10,000 tris',
      }))
    numericCheck('materials', 'materials', 'モデル', 'マテリアルスロット数（Quest Good）',
      'マテリアルスロットを 1 つ以内に収めてください。', links.modelAudit, value => ({
        status: value > 1 ? 'fail' : 'pass',
        detail: numberText(value) + ' スロット / 上限 1',
      }))
    numericCheck('textureMemoryMb', 'texture-memory', 'モデル', 'テクスチャメモリ（Quest Good）',
      'テクスチャ解像度と枚数を下げ、18 MB 以内に収めてください。', links.modelAudit, value => ({
        status: value > 18 ? 'fail' : 'pass',
        detail: mbText(value) + ' / 上限 18 MB',
      }))
  } else {
    numericCheck('downloadSizeMb', 'download-size', '容量', 'Quest ダウンロード容量',
      'Quest 版のライトマップとテクスチャを見直し、100 MB 以内に収めてください。', links.lighting, value => ({
        status: value > 100 ? 'fail' : 'pass',
        detail: 'Quest ' + mbText(value) + ' / 上限 100 MB（PC 上限 1000 MB）',
      }))
  }

  if (avatar) {
    numericCheck('syncedBits', 'synced-bits', '同期', '同期パラメーター (Synced Bits)',
      'Expression Parameters を整理し、不要なパラメーターを同期から外してください。', links.vrchatAssets, value => ({
        status: value > 256 ? 'fail' : value > 200 ? 'warn' : 'pass',
        detail: numberText(value) + ' bits / 上限 256 bits（200 bits 超過で注意）',
      }))
    pushCheck('write-defaults', '同期', 'Write Defaults の統一',
      flags.writeDefaultsConsistent ? 'pass' : 'warn',
      flags.writeDefaultsConsistent ? 'アニメーター間で統一されています。' : 'Write Defaults が未確認または不一致です。',
      'すべての Animator Controller で Write Defaults を統一し、SDK の検証を実行してください。', links.vrchatAssets)
  }

  if (avatar) {
    numericCheck('shaderWarnings', 'shader-warnings', 'シェーダー', 'シェーダー警告',
      questAvatar
        ? 'Quest 互換シェーダーへ置き換え、不要なシェーダーを削除してください。'
        : 'シェーダー警告を解消し、不安定なシェーダーを避けてください。',
      links.vrchatAssets, value => ({
        status: value > 0 ? (questAvatar ? 'fail' : 'warn') : 'pass',
        detail: value > 0 ? numberText(value) + ' 件の警告があります。' : '警告はありません。',
      }))
  }

  if (questAvatar) {
    const questGoodLimit = 4
    const fallback = profile === 'fallback-avatar'
    const checkQuestAvatarComponent = (
      key: MetricKey, id: string, title: string, toolLink: DeepLink, hardLimit: number,
    ) => {
      const limit = fallback ? questGoodLimit : hardLimit
      const limitDetail = fallback
        ? `Quest Good 上限 ${questGoodLimit}`
        : `Quest Good 目安 ${questGoodLimit} / Quest 強制上限 ${hardLimit}`
      numericCheck(key, id, 'アバター機能', title,
        `${title}を整理し、Quest Good 基準の ${questGoodLimit} 個以内に収めてください。`,
        toolLink, value => ({
          status: value > limit ? 'fail' : value > questGoodLimit ? 'warn' : 'pass',
          detail: `${numberText(value)} 個 / ${limitDetail}`,
        }))
    }
    checkQuestAvatarComponent('physBoneComponents', 'physbone-components', 'PhysBone コンポーネント', links.physBone, 8)
    checkQuestAvatarComponent('physBoneColliders', 'physbone-colliders', 'PhysBone コライダー', links.physBone, 16)
    checkQuestAvatarComponent('rankedContacts', 'ranked-contacts', 'Ranked Contacts', links.vrchatAssets, 16)
    numericCheck('audioSources', 'audio-sources', 'アバター機能', 'Audio Sources',
      'Quest ではアバターの Audio Source を削除し、ワールド側の音響に任せてください。',
      links.vrchatAssets, value => ({
        status: value > 0 ? (profile === 'fallback-avatar' ? 'fail' : 'warn') : 'pass',
        detail: numberText(value) + ' 個 / Quest 上限 0',
      }))
    numericCheck('realtimeLights', 'realtime-lights', 'アバター機能', 'リアルタイムライト',
      'アバターのリアルタイムライトを削除し、発光テクスチャやマテリアルで表現してください。',
      links.lighting, value => ({
        status: value > 0 ? (profile === 'fallback-avatar' ? 'fail' : 'warn') : 'pass',
        detail: numberText(value) + ' 灯 / アバター推奨 0',
      }))
  } else if (profile === 'pc-avatar') {
    numericCheck('realtimeLights', 'realtime-lights', 'アバター機能', 'リアルタイムライト',
      'アバターのリアルタイムライトを削除し、発光テクスチャやマテリアルで表現してください。',
      links.lighting, value => ({
        status: value > 0 ? 'warn' : 'pass',
        detail: value > 0 ? numberText(value) + ' 灯のリアルタイムライトがあります。' : 'リアルタイムライトはありません。',
      }))
  }

  if (profile === 'cross-world') {
    pushCheck('occlusion-baked', 'ワールド', 'Occlusion Culling ベイク',
      flags.occlusionBaked ? 'pass' : 'warn',
      flags.occlusionBaked ? 'Occlusion はベイク済みです。' : 'Occlusion が未完了です。Quest の描画負荷が増えます。',
      'Static オブジェクトを設定し、Occlusion Culling をベイクして可視セルを確認してください。', links.render)
    numericCheck('realtimeLights', 'realtime-lights', 'ワールド', 'リアルタイムライト',
      'Quest ではリアルタイムライトを 1 灯以下に抑え、固定光源をベイクしてください。',
      links.lighting, value => ({
        status: value > 4 ? 'fail' : value > 1 ? 'warn' : 'pass',
        detail: numberText(value) + ' 灯 / Quest 推奨 1 以下',
      }))
    numericCheck('shaderWarnings', 'shader-warnings', 'シェーダー', 'シェーダー警告',
      'Quest 互換シェーダーへ置き換え、警告を解消してください。',
      links.vrchatAssets, value => ({
        status: value > 0 ? 'fail' : 'pass',
        detail: value > 0 ? numberText(value) + ' 件の警告があります。' : '警告はありません。',
      }))
  }

  sharedFlag('blueprint-id', 'Blueprint ID の確認', flags.blueprintIdVerified,
    'VRChat SDK の Builder タブで Blueprint ID を取得・確認してください。', links.vrchatAssets)
  sharedFlag('thumbnail', 'サムネイルの設定', flags.thumbnailSet,
    'SDK の Builder タブでサムネイルを設定し、公開前に見た目を確認してください。', links.vrchatAssets)
  sharedFlag('sdk-version', 'VRChat SDK の最新版確認', flags.sdkVersionCurrent,
    'VRChat SDK を最新版へ更新し、Build & Publish を再実行してください。', links.vrchatAssets)
  if (questProfile) {
    sharedFlag('quest-shader-compatible', 'Quest シェーダー互換性の確認', flags.questShaderCompatible,
      'Quest 版で使用するシェーダーの互換性を確認し、非対応のシェーダーを置き換えてください。', links.vrchatAssets)
    sharedFlag('android-build-target', 'Android ビルドターゲット', flags.androidBuildTargetReady,
      'Unity Hub で Android Build Support を追加し、Build Target を Android に切り替えてください。', links.vrchatAssets)
  } else {
    pushCheck('android-build-target', '公開前', 'Android ビルドターゲット', 'pass',
      'このプロファイルでは Android ビルドターゲットは必須ではありません。',
      'Quest 向けビルドが必要になった場合は Android Build Support を追加してください。', links.vrchatAssets)
  }

  const summary = { pass: 0, warn: 0, fail: 0 }
  for (const check of checks) summary[check.status]++
  const status: VrchatPreflightStatus = errors.length > 0 || summary.fail > 0
    ? 'blocked'
    : summary.warn > 0 ? 'ready-with-warnings' : 'ready'
  const total = checks.length
  const base = total > 0 ? (summary.pass + summary.warn * 0.5) / total * 100 : 100
  const penalty = errors.length > 0 ? Math.min(100, errors.length * 15) : 0
  const readyScore = Math.max(0, Math.min(100, Math.round(base - penalty)))

  return { targetName, profile, status, readyScore, summary, checks, errors }
}

export function buildVrchatPreflightMarkdown(report: VrchatPreflightReport): string {
  const lines = [
    '# VRChat 公開プリフライト レポート',
    '',
    '- 対象: ' + (report.targetName ? markdownText(report.targetName) : '未設定'),
    '- プロファイル: ' + markdownText(VRCHAT_PREFLIGHT_PROFILE_LABELS[report.profile]),
    '- 総合判定: ' + VRCHAT_PREFLIGHT_STATUS_LABELS[report.status] + ' (' + report.status + ')',
    '- スコア: ' + report.readyScore + ' / 100',
    '- 件数: 合格 ' + report.summary.pass + ' / 注意 ' + report.summary.warn + ' / 不合格 ' + report.summary.fail,
  ]
  if (report.errors.length > 0) {
    lines.push('', '## 入力エラー', ...report.errors.map((error) => '- ' + markdownText(error)))
  }
  lines.push('', '## チェック項目', '', '| カテゴリ | 項目 | 判定 | 詳細 |', '| --- | --- | --- | --- |')
  for (const check of report.checks) {
    lines.push('| ' + markdownText(check.category) + ' | ' + markdownText(check.title) + ' | ' +
      VRCHAT_PREFLIGHT_SEVERITY_LABELS[check.status] + ' (' + check.status + ') | ' +
      markdownText(check.detail) + ' |')
  }
  lines.push('', '## 修正ガイド', '')
  const problems = report.checks.filter((check) => check.status !== 'pass')
  if (problems.length === 0) lines.push('修正が必要な項目はありません。')
  for (const check of problems) {
    lines.push('- **' + VRCHAT_PREFLIGHT_SEVERITY_LABELS[check.status] + '** ' + markdownText(check.title) +
      ': ' + markdownText(check.detail) + ' 対処: ' + markdownText(check.actionHint))
  }
  return lines.join('\n') + '\n'
}

export function buildVrchatPreflightJson(report: VrchatPreflightReport): string {
  return JSON.stringify({
    targetName: report.targetName,
    profile: report.profile,
    status: report.status,
    readyScore: report.readyScore,
    summary: report.summary,
    errors: report.errors,
    checks: report.checks.map((check) => ({
      id: check.id,
      category: check.category,
      title: check.title,
      status: check.status,
      detail: check.detail,
      actionHint: check.actionHint,
      ...(check.toolLink ? { toolLink: check.toolLink } : {}),
    })),
  }, null, 2) + '\n'
}
