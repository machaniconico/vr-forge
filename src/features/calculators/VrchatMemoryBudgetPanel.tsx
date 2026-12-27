import { useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  LIGHTMAP_RESOLUTIONS, MEMORY_KIND_LABELS, MEMORY_STATUS_LABELS, MEMORY_TARGET_LABELS, MEMORY_TEXTURE_SIZES,
  MESH_COMPRESSION_LEVELS, PC_TEXTURE_FORMATS, QUEST_TEXTURE_FORMATS, VRCHAT_MEMORY_LIMITS, VRCHAT_MEMORY_PRESETS,
  evaluateVrchatMemoryBudget, formatMemoryMb, generateVrchatMemoryBundle, normalizeVrchatMemoryInput,
  type VrchatMemoryBudgetInput, type VrchatMemoryBudgetReport,
} from '@/core/vrchatMemoryBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const actions = ['Editor C# 保存', 'Markdown 保存', 'JSON 保存'] as const
const textureLabels = { count4k: '4K 枚数', count2k: '2K 枚数', count1k: '1K 枚数', count512: '512px 枚数' } as const
const breakdownKeys = ['textureVramMb', 'meshRamMb', 'audioRamMb', 'lightmapVramMb'] as const
const optimizations = {
  downscale4kTo2k: '4K → 2K に縮小',
  downscale2kTo1k: '2K → 1K に縮小',
  compressQuestAstc6x6: 'Quest を ASTC 6×6 に変更',
  enableMeshCompression: 'Mesh Compression を Medium 以上に設定',
  trimUnusedBlendShapes: '未使用 BlendShape を削減（半数と仮定）',
} as const

type Comparison = VrchatMemoryBudgetReport['comparisons'][number]

function MemoryComparison({ comparison, kind, scale }: {
  comparison: Comparison
  kind: VrchatMemoryBudgetInput['kind']
  scale: number
}) {
  const { platform, before, after, reductions } = comparison
  const name = MEMORY_TARGET_LABELS[platform]
  const limits = VRCHAT_MEMORY_LIMITS[kind][platform]
  return <section className="stack rounded border border-border bg-surface-0 p-3" aria-label={name + ' メモリ予算'}>
    <div className="spread flex-wrap gap-2">
      <h3>{name} ステータス</h3>
      <div className="row flex-wrap">
        <StatusIndicator tone={tones[before.status]}>Before {MEMORY_STATUS_LABELS[before.status]}</StatusIndicator>
        <StatusIndicator tone={tones[after.status]}>After {MEMORY_STATUS_LABELS[after.status]}</StatusIndicator>
      </div>
    </div>
    <div className="text-sm text-muted-foreground tabular-nums">
      VRAM 上限 {limits.vramLimit} MB / DL 上限 {limits.dlLimit} MB
    </div>

    <figure className="stack">
      <figcaption className="spread flex-wrap gap-2 text-sm text-muted-foreground">
        <span>メモリ内訳</span>
        <span className="num tabular-nums">共通スケール 0–{formatMemoryMb(scale)} MB</span>
      </figcaption>
      <div className="row flex-wrap text-sm text-muted-foreground" aria-hidden="true">
        <span className="row"><span className="size-2 rounded bg-border-strong" />上段 Before</span>
        <span className="row"><span className="size-2 rounded bg-accent" />下段 After</span>
      </div>
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2">
        {reductions.filter(row => breakdownKeys.some(key => key === row.key)).map(row => {
          const beforeMb = row.before.toFixed(2)
          const afterMb = row.after.toFixed(2)
          return <div className="col-span-2 grid grid-cols-subgrid items-center gap-y-1 text-sm" key={row.key}>
            <dt>{row.label}</dt>
            <dd className="num text-right text-xs tabular-nums [grid-area:1/2/3/3]">
              {beforeMb === afterMb ? afterMb : `${beforeMb} → ${afterMb}`} MB
            </dd>
            <dd className="grid gap-1" aria-hidden="true">
              <div className="h-1.5 w-full overflow-hidden rounded bg-surface-2">
                <div className="h-full bg-border-strong" style={{ width: (row.before / scale * 100) + '%' }} />
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded bg-surface-2">
                <div className="h-full bg-accent" style={{ width: (row.after / scale * 100) + '%' }} />
              </div>
            </dd>
          </div>
        })}
      </dl>
    </figure>

    <div className="overflow-x-auto" role="region" aria-label={name + ' Before / After 比較'} tabIndex={0}>
      <table aria-label={name + ' のメモリ・DL容量比較（MB）'}>
        <thead><tr>
          <th scope="col">項目（MB）</th>
          <th scope="col" className="text-right">Before</th>
          <th scope="col" className="text-right">After</th>
          <th scope="col" className="text-right">差分</th>
        </tr></thead>
        <tbody>{reductions.map(row => {
          const total = row.key === 'totalVramMb' || row.key === 'estimatedDownloadMb'
          const reference = row.key === 'uncompressedTextureVramMb'
          const magnitude = Math.abs(row.saved).toFixed(2)
          const unchanged = magnitude === '0.00'
          const sign = unchanged ? '' : row.saved > 0 ? '-' : '+'
          const tone = unchanged ? 'text-muted-foreground' : row.saved > 0 ? 'text-success' : 'text-destructive'
          const numeric = `num text-right tabular-nums${reference ? ' text-muted-foreground' : ''}`
          return <tr key={row.key} className={total ? '[&>*]:border-t [&>*]:border-t-border-strong [&>*]:font-semibold' : undefined}>
            <th scope="row" className={total ? 'text-foreground' : undefined}>{row.label}</th>
            <td className={numeric}>{row.before.toFixed(2)}</td>
            <td className={numeric}>{row.after.toFixed(2)}</td>
            <td className={`num text-right tabular-nums ${tone}`}>{sign}{magnitude}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
  </section>
}

export function VrchatMemoryExport({ report, initialPreview = 0 }: {
  report: VrchatMemoryBudgetReport
  initialPreview?: number
}) {
  const [preview, setPreview] = useState(initialPreview)
  const [busy, setBusy] = useState('')
  const files = generateVrchatMemoryBundle(report)
  const file = files[preview] ?? files[0]

  async function run(action: string) {
    setBusy(action)
    try {
      if (action === 'コピー') {
        await copyCode(file.content)
      } else if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(report.input.assetName, 'MemoryBudget')
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder: 'Assets/VRForge/Memory/' + stem })
        if (await exportUnityPackage(stem + '_Memory.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
      } else {
        const selected = files[actions.findIndex(label => label === action)]
        const filename = selected.filename.slice(selected.filename.lastIndexOf('/') + 1)
        if (await exportTextFile(filename, selected.content)) toast(filename + ' を保存しました')
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <label className="field min-w-0">プレビュー・コピー対象
      <select value={file.filename} onChange={e => setPreview(e.target.selectedIndex)}>
        {files.map(item => <option key={item.filename}>{item.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {['.unitypackage 保存', ...actions, 'コピー'].map((action, index) =>
        <button key={action} type="button" className={index === 0 ? 'primary' : ''}
          disabled={!!busy} onClick={() => void run(action)}>
          {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
          {busy === action ? action + '中' : action}
        </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

function ChoiceField<T extends string | number>({ label, value, options, onChange, disabled }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return <label className="field min-w-0">{label}
    <select value={value} disabled={disabled} onChange={e => onChange(options[e.target.selectedIndex][0])}>
      {options.map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select>
  </label>
}

export function VrchatMemoryBudgetPanel({ initialPresetId, initialInput }: {
  initialPresetId?: string
  initialInput?: VrchatMemoryBudgetInput
}) {
  const seedPreset = VRCHAT_MEMORY_PRESETS.find(item => item.id === (initialInput ? initialInput.id : initialPresetId))
    ?? (!initialInput ? VRCHAT_MEMORY_PRESETS[0] : undefined)
  const [input, setInput] = useState(() => normalizeVrchatMemoryInput(initialInput ?? seedPreset))
  const [preset, setPreset] = useState(seedPreset?.id ?? '')
  const report = evaluateVrchatMemoryBudget(input)
  const { kind, target } = report.input
  const { textures, mesh, lightmaps, optimize } = input
  const scale = Math.max(1, ...report.comparisons.flatMap(({ before, after }) =>
    breakdownKeys.flatMap(key => [before[key], after[key]])))
  const world = kind === 'world'

  function update(patch: Partial<VrchatMemoryBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, id: undefined, label: undefined, ...patch }))
  }

  function updateGroup<K extends 'textures' | 'mesh' | 'lightmaps' | 'optimize'>(
    key: K, patch: Partial<VrchatMemoryBudgetInput[K]>,
  ) {
    setPreset('')
    setInput(current => ({ ...current, id: undefined, label: undefined, [key]: { ...current[key], ...patch } }))
  }

  function numberField(label: string, raw: number, normalized: number, onChange: (value: number) => void, step = 1, disabled = false) {
    return <label className="field min-w-0" key={label}>{label}
      <input type="number" className="num tabular-nums" min={0} step={step} disabled={disabled}
        value={Number.isFinite(raw) ? raw : ''} onChange={e => onChange(e.target.valueAsNumber)}
        onBlur={() => { if (raw !== normalized) onChange(normalized) }} />
    </label>
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0">
      <div className="stack">
        <h2>VRChat メモリ・DL容量設計</h2>
        <label className="field">プリセット
          <select value={preset} onChange={e => {
            const selected = VRCHAT_MEMORY_PRESETS.find(item => item.id === e.target.value)
            if (selected) {
              setInput(normalizeVrchatMemoryInput(selected))
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {VRCHAT_MEMORY_PRESETS.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">アセット名
          <input value={input.assetName} placeholder="VRChatAsset" onChange={e => update({ assetName: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <ChoiceField label="アセット種別" value={kind} options={[
            ['avatar', MEMORY_KIND_LABELS.avatar], ['world', MEMORY_KIND_LABELS.world],
          ]} onChange={kind => update({ kind })} />
          <ChoiceField label="ターゲット" value={target} options={[
            ['both', MEMORY_TARGET_LABELS.both], ['pc', MEMORY_TARGET_LABELS.pc], ['quest', MEMORY_TARGET_LABELS.quest],
          ]} onChange={target => update({ target })} />
        </div>

        <h3 className="border-t pt-3">テクスチャ</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {(Object.keys(MEMORY_TEXTURE_SIZES) as (keyof typeof MEMORY_TEXTURE_SIZES)[]).map(key =>
            numberField(textureLabels[key], textures[key], report.input.textures[key], value => updateGroup('textures', { [key]: value })))}
          <ChoiceField label="PC 形式" value={textures.pcFormat} options={PC_TEXTURE_FORMATS.map(format => [format, format])}
            disabled={target === 'quest'} onChange={pcFormat => updateGroup('textures', { pcFormat })} />
          <ChoiceField label="Quest 形式" value={textures.questFormat} options={QUEST_TEXTURE_FORMATS.map(format => [format, format])}
            disabled={target === 'pc'} onChange={questFormat => updateGroup('textures', { questFormat })} />
        </div>
        <label className="row"><input type="checkbox" checked={textures.useMipmaps}
          onChange={e => updateGroup('textures', { useMipmaps: e.target.checked })} />ミップマップを含める</label>

        <h3 className="border-t pt-3">メッシュ・オーディオ</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {numberField('三角形数', mesh.triangles, report.input.mesh.triangles, triangles => updateGroup('mesh', { triangles }))}
          {numberField('BlendShape 数', mesh.blendShapeCount, report.input.mesh.blendShapeCount, blendShapeCount => updateGroup('mesh', { blendShapeCount }))}
          <ChoiceField label="Mesh Compression" value={mesh.compression} options={MESH_COMPRESSION_LEVELS.map(level => [level, level])}
            onChange={compression => updateGroup('mesh', { compression })} />
          {numberField('音声 RAM (MB)', input.audioMb, report.input.audioMb, audioMb => update({ audioMb }), 0.01)}
        </div>

        <h3 className="border-t pt-3">ライトマップ（ワールド）</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {numberField('ライトマップ枚数', lightmaps.count, report.input.lightmaps.count, count => updateGroup('lightmaps', { count }), 1, !world)}
          <ChoiceField label="解像度" value={lightmaps.size} options={LIGHTMAP_RESOLUTIONS.map(size => [size, size + 'px'])}
            disabled={!world} onChange={size => updateGroup('lightmaps', { size })} />
        </div>

        <h3 className="border-t pt-3">最適化レバー（After）</h3>
        {(Object.keys(optimizations) as (keyof typeof optimizations)[]).map(key =>
          <label key={key} className="row">
            <input type="checkbox" checked={optimize[key]} disabled={target === 'pc' && key === 'compressQuestAstc6x6'}
              onChange={e => updateGroup('optimize', { [key]: e.target.checked })} />
            {optimizations[key]}
          </label>)}
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="VRChat メモリ・DL容量予算の評価" tabIndex={0}>
      <div className="stack">
        <div className="spread flex-wrap gap-2" role="status">
          <h2>メモリ・DL容量予算</h2>
          {target === 'both'
            ? <div role="group" className="flex flex-wrap gap-2 text-xs" aria-label="After の予算判定">
              {report.comparisons.map(({ platform, after }) => <span key={platform} className="rounded border bg-surface-0 px-2 py-1">
                <StatusIndicator tone={tones[after.status]}>
                  {MEMORY_TARGET_LABELS[platform]}: {MEMORY_STATUS_LABELS[after.status]}
                </StatusIndicator>
              </span>)}
            </div>
            : <StatusIndicator tone={tones[report.status]}>After {MEMORY_STATUS_LABELS[report.status]}</StatusIndicator>}
        </div>
        <h3>Before / After 比較</h3>
        {report.comparisons.map(comparison =>
          <MemoryComparison key={comparison.platform} comparison={comparison} kind={kind} scale={scale} />)}

        <h3>警告</h3>
        {report.warnings.length
          ? <ul className="stack list-disc pl-5">{report.warnings.map(warning =>
            <li key={warning} className="text-warning">{digits(warning)}</li>)}</ul>
          : <p className="text-sm text-muted-foreground">現在の設定に警告はありません。</p>}
        <h3>改善アクション</h3>
        <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(action =>
          <li key={action}>{digits(action)}</li>)}</ol>
        <p className="text-sm text-muted-foreground">{report.assumption}</p>

        <VrchatMemoryExport report={report} />
      </div>
    </section>
  </div>
}
