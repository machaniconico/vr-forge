import { OUTFIT_SWAP_PRESETS } from '@/core/vrchatOutfitSwap'
import { VrchatOutfitSwapEditor } from './VrchatOutfitSwapEditor'
import { CONTACT_DESIGN_PRESETS, buildContactOscPad, type ContactDesignSpec } from '@/core/vrchatContacts'
import { VrchatContactsEditor } from './VrchatContactsEditor'
import { FX_EXPRESSION_PRESETS, buildFxExpressionOscPad, type FxExpressionDesignSpec } from '@/core/vrchatFxExpressions'
import { VrchatFxExpressionsEditor } from './VrchatFxExpressionsEditor'
import { CONSTRAINT_DESIGN_PRESETS, buildConstraintOscPad, type ConstraintDesignSpec } from '@/core/vrchatConstraints'
import { VrchatConstraintsEditor } from './VrchatConstraintsEditor'
import { PLAYER_DATA_PRESETS, type PlayerDataSpec } from '@/core/vrchatPlayerData'
import { VrchatPlayerDataEditor } from './VrchatPlayerDataEditor'
import { VrchatMaterialAuditEditor } from './VrchatMaterialAuditEditor'
import { generateUdonSharpBundle, UDON_PRESETS, type UdonSharpInput } from '@/core/vrchatUdonSharp'
import { buildUnityDeployFiles, unityEntry, type DeployAssetFile, type UnityDeployPlanItem } from '@/core/unityDirectDeploy'
import {
  deployUnityAssets, getPlatformCapabilities, listUnityDeployBackups, pickProjectDirectory, previewUnityDeploy, rollbackUnityDeploy,
} from '@/lib/tauriBridge'
import { Fragment, createContext, useContext, memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { FolderOpen, Undo2, Box, Copy, Download, Radio, Plus, Save, Trash2 } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { MODEL_AUDIT_CATEGORY } from '@/data/catalog'
import { useAppStore, type LabPreviewInput } from '@/store/useAppStore'
import { app, fail, toast } from '@/components/ui/common'
import type { GeneratedFile } from '@/core/generators'
import { buildUnityPackage, unityPackageStem, type UnityPackageEntry, type UnityTextureRole } from '@/core/unityPackage'
import {
  ATLAS_PRESETS, generateAtlasUnityBundle, normalizeAtlasInput, packTextureAtlas, type AtlasPackInput, type AtlasSlotInput,
} from '@/core/vrchatTextureAtlas'
import { buildOscGimmickPad } from '@/core/vrchatOscPad'
import { safeName } from '@/core/safeName'
import {
  VRCHAT_TEXTURE_PRESETS, encodeRgbaToPng, generateVrchatTexture, generateWorldPbrSet,
  pngToDataUrl, type RgbaImage, type VrchatTextureInput,
} from '@/core/vrchatTextures'
import {
  AVATAR_GIMMICK_PRESETS, evaluateAvatarGimmick, generateAvatarGimmickBundle,
  type AvatarGimmickSpec, type PhysBoneConfig,
} from '@/core/vrchatAvatarGimmick'
import {
  WORLD_PACK_PRESETS, generateWorldPackFiles, normalizeWorldPackInput, previewWorldPackFiles, type WorldPackInput,
} from '@/core/vrchatWorldPack'
import {
  PROP_GLB_PRESETS, buildPropMesh, encodePropToGlb, generatePropUnitySetup, projectPropSvgPreview, type PropGlbInput,
} from '@/core/vrchatPropGlb'
import { exportBinaryZip, exportGlbFile, exportPngFile, exportProjectZip, exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import {
  AVATAR_RANK_PRESETS, analyzeAvatarGlb, evaluateAvatarRank, generateAvatarOptimizerBundle, type AvatarRankInput, type VrchatRank,
} from '@/core/vrchatAvatarOptimizer'
import {
  SHADER_PRESETS, generateShaderPresetBundle, renderShaderPreviewSphere, shaderDiagnostics, type ShaderPresetInput,
} from '@/core/vrchatShaderPreset'
import { CodeHighlight } from './CodeHighlight'

type Editor<T> = { input: T; change: (value: T) => void }

function NumberField({ label, value, change, min, max, step, decimals }: {
  label: string; value: number; change: (n: number) => void; min: number; max: number; step: number; decimals?: number
}) {
  const [draft, setDraft] = useState<string>()
  return <label className="field min-w-0">{label}
    <input className="num w-full" type="number" min={min} max={max} step={step} value={draft ?? (decimals !== undefined ? value.toFixed(decimals) : value)}
      onChange={e => {
        setDraft(e.target.value)
        const n = e.target.valueAsNumber
        if (Number.isFinite(n)) change(Math.max(min, Math.min(max, step === 1 ? Math.round(n) : n)))
      }} onBlur={() => setDraft(undefined)} />
  </label>
}

function preset<T>(values: T[], input: T, change: (value: T) => void, name: (value: T) => string) {
  return <label className="field">プリセット
    <select value={values.indexOf(input)} onChange={e => change(values[Number(e.target.value)])}>
      <option disabled value={-1}>カスタム</option>
      {values.map((p, i) => <option key={i} value={i}>{name(p)}</option>)}
    </select>
  </label>
}

type Keys<T, V> = { [K in keyof T]-?: T[K] extends V ? K : never }[keyof T] & string
function fields<T extends object>(input: T, change: (value: T) => void) {
  const update = (key: keyof T, value: unknown) => change({ ...input, [key]: value })
  return {
    select<K extends Keys<T, string | number>>(key: K, label: string, options: readonly T[K][], labels?: string[]) {
      return <label className="field">{label}
        <select value={options.indexOf(input[key])} onChange={e => update(key, options[Number(e.target.value)])}>
          {options.map((value, i) => <option key={i} value={i}>{labels?.[i] ?? String(value)}</option>)}
        </select>
      </label>
    },
    number(key: Keys<T, number>, label: string, min = 0, max = 1, step = 0.01, decimals?: number) {
      return <NumberField key={key} label={label} value={Number(input[key])} decimals={decimals} min={min} max={max} step={step}
        change={n => update(key, n)} />
    },
    text(key: Keys<T, string>, label: string) {
      return <label className="field">{label}
        <input value={String(input[key])} onChange={e => update(key, e.target.value)} />
      </label>
    },
    color(key: Keys<T, string>, label: string, showHex = false) {
      const value = String(input[key])
      const picker = <input type="color" className="w-full min-w-0 cursor-pointer" value={value}
        onChange={e => update(key, e.target.value)} />
      return <label className="field min-w-0 flex-1">{label}
        {showHex ? <span className="row">{picker}<code className="shrink-0">{value.toUpperCase()}</code></span> : picker}
      </label>
    },
    check(key: Keys<T, boolean>, label: string, disabled = false) {
      return <label><input type="checkbox" disabled={disabled} checked={!disabled && Boolean(input[key])}
        onChange={e => update(key, e.target.checked)} />{label}</label>
    },
  }
}

function Split({ controls, children }: { controls: ReactNode; children: ReactNode }) {
  return <div className="split studio-code">
    <aside className="panel scroll pad max-h-full self-start"><div className="stack">{controls}</div></aside>
    <section className="panel scroll pad min-w-0"><div className="column min-h-full gap-3">{children}</div></section>
  </div>
}

type BuildFiles = () => DeployAssetFile[]
const DeployContext = createContext<((build: BuildFiles) => void) | null>(null)
const deployLabels = { create: '新規', overwrite: '上書き', unchanged: '変更なし' }
type Preview = { files: DeployAssetFile[]; plan: UnityDeployPlanItem[] }

function UnityTarget({ children }: { children: ReactNode }) {
  const desktop = getPlatformCapabilities().directProjectExport
  const [root, setRoot] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [backupId, setBackupId] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (preview) heading.current?.focus()
    else trigger.current?.focus()
  }, [preview])

  function target(path: string) {
    if (path !== root) {
      setRoot(path)
      setBackupId('')
      setNotice('')
    }
    setError('')
  }

  async function run(label: string, task: () => Promise<void>, refreshAfter = false) {
    if (busy) return
    setBusy(label)
    setError('')
    try {
      await task()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (refreshAfter) await refreshBackups(root)
      setBusy('')
    }
  }

  async function refreshBackups(path: string) {
    try {
      const ids = await listUnityDeployBackups(path)
      setBackupId(ids[0] ?? '')
    } catch (err) {
      setError(previous => [previous, 'バックアップ一覧を取得できませんでした。' + String(err)].filter(Boolean).join(' '))
    }
  }

  async function pick() {
    const path = await pickProjectDirectory(false)
    if (path) {
      target(path)
      await refreshBackups(path)
    }
    return path
  }

  function review(build: BuildFiles) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    void run('配置先を確認中…', async () => {
      const path = root || await pick()
      if (!path) return
      const files = build()
      const plan = await previewUnityDeploy(path, files)
      setPreview({ files, plan })
    })
  }

  function confirm() {
    if (!preview) return
    void run('バックアップと配置を実行中…', async () => {
      try {
        const result = await deployUnityAssets(root, preview.files)
        setBackupId(result.backupId)
        setNotice(result.appliedFiles.length + ' 件を配置しました。')
      } finally {
        setPreview(null)
      }
    }, true)
  }

  function rollback() {
    if (!backupId) return
    void run('復元中…', async () => {
      const restored = await rollbackUnityDeploy(root, backupId)
      setNotice(restored.length + ' 件を配置前の状態に戻しました。')
      setBackupId('')
    }, true)
  }

  const changes = preview?.plan.filter(item => item.status !== 'unchanged').length
  return <div className="column flex-1 gap-3">
    <div className="shrink-0 rounded-control border border-border-strong bg-surface-2 px-3 py-2 text-sm">
      {desktop ? <div className="row flex-wrap" aria-label="Unity プロジェクト" role="group">
        <button disabled={!!busy || !!preview} onClick={() => void run('選択中…', async () => { await pick() })}>
          <FolderOpen />{root ? '配置先を変更' : 'Unity プロジェクトを選択'}
        </button>
        {root && <>
          <span className="num min-w-0 flex-1 basis-48 break-all" dir="auto">{root}</span>
          <button disabled={!!busy || !!preview} onClick={() => target('')}>クリア</button>
        </>}
        <span role="status">{busy || (!preview && notice)}</span>
        {backupId && !preview && <>
          <span className="num min-w-0 break-all text-xs">{backupId}</span>
          <button disabled={!!busy} onClick={rollback}><Undo2 />直前の配置をロールバック</button>
        </>}
      </div> : <p>Unity プロジェクトへの直接配置はデスクトップ版で利用できます。</p>}
    </div>
    {error && <p role="alert" className="text-warning break-all">{error}</p>}
    {preview && <section className="panel column flex-1 gap-3 pad" aria-labelledby="unity-review"
      onKeyDown={e => { if (e.key === 'Escape' && !busy) setPreview(null) }}>
      <h2 id="unity-review" ref={heading} tabIndex={-1}>Unity への配置内容を確認</h2>
      <div className="row flex-wrap tabular-nums">
        {Object.entries(deployLabels).map(([status, label]) =>
          <span key={status}>{label} {preview.plan.filter(item => item.status === status).length} 件</span>)}
      </div>
      <ul className="scroll text-sm" tabIndex={0} aria-label="配置ファイル">
        {preview.plan.map(item => <li className="row py-1" key={item.relativePath}>
          <span className={'w-20 shrink-0 ' + (item.status === 'overwrite' ? 'text-warning' : '')}>{deployLabels[item.status]}</span>
          <span className="num min-w-0 flex-1 break-all">{item.relativePath}</span>
          <span className="text-muted-foreground tabular-nums">{item.nextBytes.toLocaleString('ja-JP')} B</span>
        </li>)}
      </ul>
      <div className="spread flex-wrap">
        <p className="text-sm text-muted-foreground">{changes ? '上書きするファイルは配置前にバックアップします。' : 'すべて配置済みです。'}</p>
        <div className="row">
          <button disabled={!!busy} onClick={() => setPreview(null)}>{changes ? 'キャンセル' : '閉じる'}</button>
          <button className="primary" disabled={!!busy || !changes} onClick={confirm}>配置を実行</button>
        </div>
      </div>
    </section>}
    <DeployContext.Provider value={desktop ? review : null}>
      <div className="column flex-1 gap-3" style={preview ? { display: 'none' } : undefined} inert={!!busy}>
        {children}
      </div>
    </DeployContext.Provider>
  </div>
}

type Action = { buildDeploy?: BuildFiles; disabled?: boolean; label: string; icon?: ReactNode; primary?: boolean; message: string; run: () => Promise<string | null | void> }
function Actions({ actions, disabled, children }: { actions: Action[]; disabled?: boolean; children?: ReactNode }) {
  const review = useContext(DeployContext)
  const [busy, setBusy] = useState('')
  async function perform(action: Action) {
    if (busy || disabled) return
    setBusy(action.label)
    try {
      if (await action.run() !== null) toast(action.message)
    } catch (error) {
      fail(error)
    } finally {
      setBusy('')
    }
  }
  return <div className="row flex-wrap" aria-busy={!!busy}>
    {children}
    {actions.map(action => {
      const build = action.buildDeploy
      return <Fragment key={action.label}>
        <button className={action.primary ? 'primary' : undefined}
          disabled={!!busy || disabled || action.disabled} onClick={() => void perform(action)}>
          {action.icon ?? (action.label === 'コピー' ? <Copy /> : <Download />)}
          {busy === action.label ? '処理中' : action.label}
        </button>
        {review && build && <button disabled={!!busy || disabled || action.disabled} onClick={() => review(build)}>
          <FolderOpen />Unity へ直接配置
        </button>}
      </Fragment>
    })}
  </div>
}

const textEntries = (files: GeneratedFile[]) => files.map(({ filename, content }) => ({ relativePath: filename, content }))

function packageAction(folder: string, stem: string, entries: () => UnityPackageEntry[]): Action {
  const rootFolder = `Assets/VRForge/${folder}/${stem}`
  return {
    buildDeploy: () => buildUnityDeployFiles(entries(), rootFolder),
    label: '.unitypackage 保存',
    primary: true,
    message: stem + '.unitypackage を保存しました',
    run: () => {
      const files = entries().map(unityEntry)
      const { bytes } = buildUnityPackage(files, { rootFolder })
      return exportUnityPackage(stem, bytes)
    },
  }
}

const textureRoles: Record<VrchatTextureInput['kind'], UnityTextureRole> = {
  matcap: 'matcap', 'toon-ramp': 'toon-ramp', 'expression-icon': 'icon',
  'emission-mask': 'linear-mask', 'world-pbr': 'albedo',
}

function pbrEntry(relativePath: string, content: Uint8Array): UnityPackageEntry {
  const textureRole = relativePath.endsWith('_normal.png') ? 'normal'
    : relativePath.endsWith('_roughness.png') ? 'linear-mask' : 'albedo'
  return { relativePath, content, textureRole }
}

function Files({ files, actions }: { files: GeneratedFile[]; actions: Action[] }) {
  const [index, select] = useState(0)
  const file = files[index]
  return <>
    <Actions disabled={!file} actions={[
      { label: 'コピー', message: file?.filename + ' をコピーしました', run: () => navigator.clipboard.writeText(file.content) },
      { label: 'コード保存', icon: <Save />, message: file?.filename + ' を保存しました', run: () => exportTextFile(file.filename, file.content) },
      ...actions,
    ]}>
      <select className="num min-w-0 max-w-full" aria-label="生成ファイル" disabled={!file}
        value={index} onChange={e => select(Number(e.target.value))}>
        {files.map(({ filename }, i) => <option key={filename} value={i}>{filename}</option>)}
      </select>
    </Actions>
    {file ? <CodeHighlight code={file.content} language={file.language} /> : <p>設定を修正するとプレビューを表示します。</p>}
  </>
}

function Canvas({ image, label }: { image: RgbaImage; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const data = ctx.createImageData(image.width, image.height)
    data.data.set(image.rgba)
    ctx.putImageData(data, 0, 0)
  }, [image])
  return <figure className="min-w-0 flex-1 text-center">
    <canvas ref={ref} aria-label={label} width={image.width} height={image.height}
      className="mx-auto max-h-[clamp(10rem,calc(100vh-23rem),32rem)] max-w-full bg-surface-0 object-contain" />
    <figcaption className="num mt-1 text-xs text-muted-foreground">{label}</figcaption>
  </figure>
}

type Pbr = Extract<VrchatTextureInput, { kind: 'world-pbr' }>
function Maps({ maps }: { maps: ReturnType<typeof generateWorldPbrSet> }) {
  return <div className="row">
    <Canvas image={maps.albedo} label="Albedo" />
    <Canvas image={maps.normal} label="Normal" />
    <Canvas image={maps.roughness} label="Roughness" />
  </div>
}

const patterns = ['cyber-tile', 'wood-planks', 'tatami-grid', 'neon-panel', 'concrete-panel'] as const
function pbrFields(input: Pbr, change: (value: Pbr) => void) {
  const f = fields(input, change)
  return <>
    {f.select('pattern', 'パターン', patterns)}
    <div className="row">{f.color('primaryHex', '主色')}{f.color('secondaryHex', '副色')}{f.color('accentHex', '差し色')}</div>
    <div className="grid grid-cols-2 gap-2">{f.number('repeat', '繰り返し', 2, 12, 1)}{f.number('roughnessBase', '粗さ', 0.1, 0.95)}</div>
  </>
}

function textureFields(t: VrchatTextureInput, change: (t: VrchatTextureInput) => void) {
  switch (t.kind) {
    case 'matcap': {
      const f = fields(t, change)
      return <>
        {f.select('style', 'スタイル', ['metallic', 'ceramic', 'toon-rim', 'hologram'])}
        <div className="row">{f.color('baseHex', '基本色')}{f.color('rimHex', 'リム色')}</div>
        {f.number('specularPower', '鏡面反射指数', 4, 128, 1)}{f.number('ambient', '環境光', 0, 0.6)}
      </>
    }
    case 'toon-ramp': {
      const f = fields(t, change)
      return <>
        <div className="row">{f.color('shadowHex', '影')}{f.color('midHex', '中間')}{f.color('litHex', '光')}</div>
        {f.number('steps', '段階数', 2, 6, 1)}{f.number('softness', '柔らかさ')}
      </>
    }
    case 'expression-icon': {
      const f = fields(t, change)
      return <>
        {f.select('emblem', '絵柄', ['toggle', 'outfit', 'light', 'audio', 'wings', 'camera', 'sparkle', 'lock'])}
        {f.select('frame', 'フレーム', ['circle', 'rounded', 'hex'])}
        <div className="row">{f.color('bgHex', '背景')}{f.color('fgHex', '前景')}{f.color('accentHex', '差し色')}</div>
      </>
    }
    case 'emission-mask': {
      const f = fields(t, change)
      return <>
        {f.select('pattern', 'パターン', ['circuit', 'hex-grid', 'scanline', 'pulse-ring'])}
        <div className="row">{f.color('bgHex', '背景')}{f.color('fgHex', '前景')}</div>
        {f.number('density', '密度', 2, 16, 1)}{f.number('thickness', '太さ', 0.05, 0.5)}
      </>
    }
    case 'world-pbr': return pbrFields(t, change)
  }
}

function tryOn(asset: LabPreviewInput) {
  app().setLabPreviewAsset(asset)
  app().openDeepLink({ targetTab: 'lab', presetParams: { sceneId: MODEL_AUDIT_CATEGORY } })
}

function tryPbr(name: string, { albedo, normal, roughness }: ReturnType<typeof generateWorldPbrSet>) {
  tryOn({ kind: 'pbr', name, width: albedo.width, height: albedo.height,
    albedo: new Uint8Array(albedo.rgba), normal: new Uint8Array(normal.rgba), roughness: new Uint8Array(roughness.rgba) })
}

const png = (image: RgbaImage) => encodeRgbaToPng(image.width, image.height, image.rgba)
export function Textures({ input, change }: Editor<VrchatTextureInput>) {
  const maps = useMemo(() => input.kind === 'world-pbr' ? generateWorldPbrSet(input) : null, [input])
  const stem = safeName(input.name || input.kind)
  const pkgStem = unityPackageStem(input.name || input.kind, input.kind)
  const image = maps ? { ...maps.albedo, filename: stem + '_albedo.png' } : generateVrchatTexture(input)
  const kind = input.kind
  const name = input.name || stem
  const preview = maps ? () => tryPbr(name, maps)
    : kind === 'matcap' || kind === 'toon-ramp'
      ? () => tryOn({ kind, name, width: image.width, height: image.height, rgba: new Uint8Array(image.rgba) })
      : null
  const actions: Action[] = [{
    label: maps ? 'Albedo PNG 保存' : 'PNG 保存', message: image.filename + ' を保存しました',
    run: () => exportPngFile(image.filename, pngToDataUrl(png(image))),
  }]
  const entries = (name: string) => maps
    ? Object.entries(maps).map(([key, map]) => pbrEntry(name + '_' + key + '.png', png(map)))
    : [{ relativePath: name + '.png', content: png(image), textureRole: textureRoles[input.kind] }]
  if (maps) actions.push({
    label: 'PBR ZIP 保存', message: 'PNG 3 枚を ZIP に保存しました',
    run: () => exportBinaryZip(stem, entries(stem)),
  })
  actions.push(packageAction('Textures', pkgStem, () => entries(pkgStem)))
  return <Split controls={<>
    {preset(VRCHAT_TEXTURE_PRESETS, input, change, p => p.name ?? p.kind)}
    <label className="field">種類
      <select value={input.kind} onChange={e => change(VRCHAT_TEXTURE_PRESETS.find(p => p.kind === e.target.value)!)}>
        {VRCHAT_TEXTURE_PRESETS.map(p => <option key={p.kind}>{p.kind}</option>)}
      </select>
    </label>
    {fields(input, change).select('size', 'サイズ (px)', input.kind === 'matcap' || maps ? [256, 512, 1024] : [256, 512])}
    {textureFields(input, change)}
  </>}>
    <div className="spread flex-wrap">
      <h2 className="num break-all">{image.filename} · {image.width} × {image.height}</h2>
      <Actions actions={actions} />
    </div>
    {preview && <button type="button" className="self-start" onClick={preview}>3D Lab で試着</button>}
    {maps ? <Maps maps={maps} /> : <Canvas image={image} label={input.kind} />}
  </Split>
}

const bones: PhysBoneConfig[] = [
  ...AVATAR_GIMMICK_PRESETS.flatMap(p => p.physBones),
  { id: 'skirt', preset: 'skirt', rootTransformName: 'Skirt', pull: 0.5, spring: 0.2,
    stiffness: 0.45, immobility: 0.2, gravity: 0.1, radius: 0.03, limitAngle: 30 },
  { id: 'ribbon', preset: 'ribbon', rootTransformName: 'Ribbon', pull: 0.2, spring: 0.5,
    stiffness: 0.12, immobility: 0.1, gravity: 0.2, radius: 0.015, limitAngle: 50 },
]

function nextName(prefix: string, used: string[]) {
  let n = 1
  while (used.includes(prefix + n)) n++
  return prefix + n
}

export function AvatarEditor({ input, change }: Editor<AvatarGimmickSpec>) {
  const f = fields(input, change)
  const { items, physBones } = input
  const stem = safeName(input.avatarName)
  const pkgStem = unityPackageStem(input.avatarName)
  const report = evaluateAvatarGimmick(input)
  const over = report.status === 'over'
  const errors = over ? [...report.errors, '同期パラメータが 256 bit を超えています'] : report.errors
  const files = errors.length ? [] : generateAvatarGimmickBundle(input)
  function addItem() {
    const id = nextName('Toggle', items.flatMap(item => [item.id, item.paramName]))
    change({ ...input, items: [...items, { id, name: id, menuLabel: id, targetPath: id, paramName: id,
      kind: 'toggle', paramType: 'Bool', defaultValue: 0, synced: true, saved: true }] })
  }
  function addBone() {
    const id = nextName('Bone', physBones.map(b => b.id))
    const bone = bones.find(b => !physBones.some(p => p.rootTransformName === b.rootTransformName))
    change({ ...input, physBones: [...physBones, { ...(bone ?? { ...bones[0], rootTransformName: id }), id }] })
  }
  return <Split controls={<>
    {preset(AVATAR_GIMMICK_PRESETS, input, change, p => p.avatarName)}
    {f.text('avatarName', 'アバター名')}
    {f.check('useModularAvatar', 'Modular Avatar')}
    <h2>ギミック ({items.length})</h2>
    {items.map((item, i) => {
      const set = (value: typeof item) => change({ ...input, items: items.map(p => p === item ? value : p) })
      const row = fields(item, set)
      return <fieldset key={item.id} className="grid min-w-0 gap-2 border-t border-border pt-2">
        <legend>ギミック {i + 1}</legend>
        {row.text('menuLabel', 'メニュー名')}
        <label className="field">種類
          <select value={item.kind} onChange={e => {
            const kind = e.target.value as typeof item.kind
            set({ ...item, kind, defaultValue: 0, optionCount: item.optionCount ?? 2,
              paramType: kind === 'toggle' ? 'Bool' : kind === 'radial' ? 'Float' : 'Int' })
          }}>
            <option>toggle</option><option>radial</option><option>outfit-swap</option>
          </select>
        </label>
        {row.select('paramType', '型', ['Bool', 'Int', 'Float'])}
        {row.text('paramName', 'パラメータ名')}
        {row.text('targetPath', '対象パス')}
        {item.kind === 'outfit-swap' && <NumberField label="衣装数" value={item.optionCount ?? 2}
          min={2} max={256} step={1} change={optionCount => set({ ...item, optionCount })} />}
        {row.number('defaultValue', '初期値', 0, item.kind === 'outfit-swap' ? (item.optionCount ?? 2) - 1 : 1,
          item.kind === 'radial' ? 0.01 : 1)}
        <div className="row">{row.check('synced', '同期')}{row.check('saved', '保存')}</div>
        <button className="destructive" aria-label={`ギミック ${i + 1} を削除`}
          onClick={() => change({ ...input, items: items.filter(p => p !== item) })}><Trash2 />削除</button>
      </fieldset>
    })}
    <button onClick={addItem}><Plus />ギミック追加</button>
    <h2>PhysBone ({physBones.length})</h2>
    {physBones.map((bone, i) => {
      const set = (value: PhysBoneConfig) => change({ ...input, physBones: physBones.map(p => p === bone ? value : p) })
      return <fieldset key={bone.id} className="grid min-w-0 gap-2 border-t border-border pt-2">
        <legend>PhysBone {i + 1}</legend>
        <label className="field">プリセット
          <select value={bone.preset} onChange={e => set({ ...bones.find(b => b.preset === e.target.value)!, id: bone.id })}>
            {bones.map(b => <option key={b.preset}>{b.preset}</option>)}
          </select>
        </label>
        {fields(bone, set).text('rootTransformName', 'ルート Transform')}
        <button className="destructive" aria-label={`PhysBone ${i + 1} を削除`}
          onClick={() => change({ ...input, physBones: physBones.filter(p => p !== bone) })}><Trash2 />削除</button>
      </fieldset>
    })}
    <button onClick={addBone}><Plus />PhysBone 追加</button>
  </>}>
    <div className="spread flex-wrap" role="status">
      <h2 className="num">同期 {report.syncedBits} / {report.limitBits} bit</h2>
      <StatusIndicator tone={errors.length ? 'error' : report.status === 'ok' ? 'ok' : 'warn'}>
        {over ? '上限超過' : errors.length ? '設定エラー' : report.status === 'warn' ? '残りわずか' : '上限内'}
      </StatusIndicator>
    </div>
    <div className="h-2 overflow-hidden rounded bg-surface-0" role="meter" aria-label="同期ビット使用量"
      aria-valuemin={0} aria-valuemax={report.limitBits} aria-valuenow={Math.min(report.syncedBits, report.limitBits)}>
      <div className={`h-full ${over ? 'bg-destructive' : report.status === 'warn' ? 'bg-warning' : 'bg-success'}`}
        style={{ width: Math.min(100, 100 * report.syncedBits / report.limitBits) + '%' }} />
    </div>
    {!!errors.length && <ul role="alert" className="text-destructive break-all">
      {errors.map((error, i) => <li key={i}>{error}</li>)}
    </ul>}
    <Files files={files} actions={[{
      label: 'OSC ライブテストへ送る', icon: <Radio />, message: 'OSC テスターにライブパッドを開きました',
      run: async () => {
        const oscGimmickPad = buildOscGimmickPad(input)
        if (!oscGimmickPad.controls.length) throw Error('OSC 用のギミックを追加してください')
        if (oscGimmickPad.controls.length !== items.length)
          throw Error('パラメータ名から OSC の予約文字（/ # * ? [ ] { } ,）を除いてください')
        app().openVrchatAssetOsc(oscGimmickPad, { mode: 1, draft: input })
      },
    }, {
      label: 'ZIP 保存', message: '3 ファイルを ZIP に保存しました',
      run: () => exportProjectZip(stem, textEntries(files)),
    }, packageAction('Avatars', pkgStem, () => textEntries(pkgStem === stem
      ? files : generateAvatarGimmickBundle({ ...input, avatarName: pkgStem })))]} />
  </Split>
}

// Scalar props keep map rendering independent of script-only edits.
const WorldMaps = memo(function WorldMaps(texture: Pbr) {
  const maps = generateWorldPbrSet(texture)
  return <>
    <button type="button" className="self-start" onClick={() => tryPbr(texture.name || texture.kind, maps)}>3D Lab で PBR 試着</button>
    <Maps maps={maps} />
  </>
})

export function WorldEditor({ input, change }: Editor<WorldPackInput>) {
  const f = fields(input, change)
  const { stem, textFiles, textureInput } = previewWorldPackFiles(input)
  const pkgStem = unityPackageStem(input.name)
  const packageInput = pkgStem === safeName(input.name) && input.name.trim() ? input : { ...input, name: pkgStem }
  const entries = (source: WorldPackInput) => {
    const pack = generateWorldPackFiles(source)
    return [
      ...pack.binaryFiles.map(({ filename, bytes }) => pbrEntry(filename, bytes)),
      ...textEntries(pack.textFiles),
    ]
  }
  const canSync = normalizeWorldPackInput({ ...input, synced: true }).synced
  return <Split controls={<>
    {preset(WORLD_PACK_PRESETS, input, change, p => p.name)}
    {f.select('target', 'ターゲット', ['vrchat-udon', 'unity-urp'], ['VRChat SDK3 UdonSharp', 'Unity 6 URP C# / XRI'])}
    {f.text('name', '素材名')}
    {f.select('gimmick', 'ギミック', ['mirror-toggle', 'synced-light', 'audio-zone', 'teleport-portal', 'join-bell'])}
    {f.check('synced', 'ネットワーク同期', !canSync)}
    {f.number('emissionPulseHz', '発光パルス (Hz)', 0, 10, 0.1)}
    {f.select('textureSize', 'サイズ (px)', [256, 512])}
    {pbrFields(textureInput, ({ pattern, primaryHex, secondaryHex, accentHex, repeat, roughnessBase }) =>
      change({ ...input, pbrPattern: pattern, primaryHex, secondaryHex, accentHex, repeat, roughnessBase }))}
  </>}>
    <WorldMaps {...textureInput} name={input.name || stem} />
    <Files files={textFiles} actions={[{
      label: 'フルパック ZIP 保存', message: 'PNG 3 枚とテキスト 4 ファイルを ZIP に保存しました',
      run: () => exportBinaryZip(stem, entries(input)),
    }, packageAction('Worlds', pkgStem, () => entries(packageInput))]} />
  </Split>
}

function PropPreview({ input }: { input: PropGlbInput }) {
  const [yaw, setYaw] = useState(28)
  const [pitch, setPitch] = useState(18)
  const mesh = useMemo(() => buildPropMesh(input), [input])
  const faces = projectPropSvgPreview(mesh, yaw, pitch)
  // Depth shading separates raised details from parallel faces.
  const near = faces.at(-1)?.depth ?? 0
  const span = Math.max(near - (faces[0]?.depth ?? 0), 0.000001)
  const emission = 100 * input.emissiveStrength / (2 + input.emissiveStrength)
  const tint = `color-mix(in srgb, ${input.emissiveHex} ${emission}%, ${input.baseHex})`
  return <>
    <svg role="img" aria-label="3D プロップのプレビュー" viewBox="0 0 256 256"
      className="h-[clamp(9rem,28vh,18rem)] w-full bg-surface-0" fill={input.baseHex}>
      <path d="M16 208H240 M8 224H248 M0 240H256 M128 194V252 M80 200L48 252 M176 200L208 252"
        fill="none" stroke="var(--color-border)" strokeWidth={0.8} aria-hidden="true" />
      {faces.map(({ points, shade, depth }, i) => {
        const light = Math.min(1, Math.max(0.32, shade * (1 - 0.7 * (near - depth) / span)))
        const fill = `color-mix(in srgb, ${tint} ${light * 100}%, var(--color-surface-0))`
        const stroke = `color-mix(in srgb, var(--color-foreground) 22%, ${fill})`
        return <polygon key={i} points={points} fill={fill} stroke={stroke} strokeWidth={0.6} />
      })}
    </svg>
    <div className="grid grid-cols-2 gap-5">
      <label className="field num">Yaw {yaw}°
        <input type="range" min={-180} max={180} value={yaw} onChange={e => setYaw(e.target.valueAsNumber)} />
      </label>
      <label className="field num">Pitch {pitch}°
        <input type="range" min={-90} max={90} value={pitch} onChange={e => setPitch(e.target.valueAsNumber)} />
      </label>
    </div>
  </>
}

export function PropEditor({ input, change }: Editor<PropGlbInput>) {
  const f = fields(input, change)
  const { stem, filename, glb, stats } = encodePropToGlb(input)
  const pkgStem = unityPackageStem(input.name)
  const files = generatePropUnitySetup(input, filename)
  const entries = () => [{ relativePath: filename, content: glb }, ...textEntries(files)]
  return <Split controls={<>
    {preset(PROP_GLB_PRESETS, input, change, p => p.name)}
    {f.select('target', 'ターゲット', ['vrchat-avatar', 'vrchat-world', 'unity-urp'],
      ['VRChat アバター', 'VRChat ワールド', 'Unity 6 URP'])}
    {f.text('name', 'プロップ名')}
    {f.select('kind', '種類', PROP_GLB_PRESETS.map(p => p.kind))}
    <div className="grid grid-cols-2 gap-2">
      {f.number('widthM', '幅 (m)', 0.001, 100, 0.001)}{f.number('heightM', '高さ (m)', 0.001, 100, 0.001)}
      {f.number('depthM', '奥行 (m)', 0.001, 100, 0.001)}{f.number('segments', '分割数', 6, 32, 1)}
    </div>
    <div className="row">{f.color('baseHex', '基本色')}{f.color('emissiveHex', '発光色')}</div>
    {f.number('metallic', '金属度')}{f.number('roughness', '粗さ', 0.05, 1)}{f.number('emissiveStrength', '発光強度', 0, 5)}
  </>}>
    <PropPreview key={input.kind} input={input} />
    <div className="row flex-wrap num">
      <span>三角形 {stats.triangleCount} · 頂点 {stats.vertexCount} · {stats.byteLength} B</span>
      <StatusIndicator tone="warn">Quest Rank 要確認</StatusIndicator>
    </div>
    <button type="button" className="self-start" onClick={() => tryOn({ kind: 'glb', name: filename, bytes: glb })}>
      3D Lab で 3D 試着
    </button>
    <p className="text-muted-foreground">{stats.questRankNote}</p>
    <Files files={files} actions={[
      { label: 'GLB 保存', message: filename + ' を保存しました', run: () => exportGlbFile(filename, glb) },
      { label: 'フル ZIP 保存', message: 'GLB、Prefab 設定スクリプト、README を ZIP に保存しました',
        run: () => exportBinaryZip(stem, entries()) },
      packageAction('Props', pkgStem, () => {
        if (pkgStem === safeName(input.name)) return entries()
        const packageInput = { ...input, name: pkgStem }
        const asset = encodePropToGlb(packageInput)
        return [
          { relativePath: asset.filename, content: asset.glb },
          ...textEntries(generatePropUnitySetup(packageInput, asset.filename)),
        ]
      }),
    ]} />
  </Split>
}

function displayMetric(metric: string, value: number) {
  return metric.endsWith('MiB') ? value.toFixed(2) : value.toLocaleString('ja-JP')
}

const rankClass: Record<VrchatRank, string> = {
  Excellent: 'text-success',
  Good: 'text-success',
  Medium: 'text-warning',
  Poor: 'text-warning',
  'Very Poor': 'text-destructive',
}

export function AvatarRankEditor({ input, change }: Editor<AvatarRankInput>) {
  const picker = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const f = fields(input, change)
  const report = evaluateAvatarRank(input)
  const files = generateAvatarOptimizerBundle(input, report)
  const pkgStem = unityPackageStem(input.avatarName)
  async function load(file: File) {
    setLoading(true)
    try {
      if (file.size > 64 * 1024 * 1024) throw new Error('64 MiB 以下の GLB / VRM を選択してください。')
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (!picker.current) return
      change(analyzeAvatarGlb(bytes, file.name, input))
      toast('アバターの診断値を読み込みました')
    } catch (error) {
      fail(error)
    } finally {
      setLoading(false)
    }
  }
  return <Split controls={<>
    <input ref={picker} type="file" hidden accept=".glb,.vrm" onChange={e => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (file) void load(file)
    }} />
    <button disabled={loading} aria-busy={loading} onClick={() => picker.current?.click()}>
      {loading ? '読込中' : 'GLB / VRM 読込'}
    </button>
    <fieldset disabled={loading} className="grid min-w-0 gap-3">
      {preset(AVATAR_RANK_PRESETS, input, change, p => p.avatarName)}
      {f.text('avatarName', 'アバター名')}
      <div className="grid grid-cols-2 gap-2">
        {f.select('targetPlatform', '対象', ['pc', 'quest'], ['PC', 'Quest'])}
        {f.select('targetRank', '目標ランク', ['Excellent', 'Good', 'Medium', 'Poor'])}
      </div>
      <div className="grid grid-cols-2 items-end gap-2 [&_.field]:text-xs">
        {report.metrics.map(({ metric, label }) => f.number(metric, label, 0, Number.MAX_SAFE_INTEGER,
          metric.endsWith('MiB') ? 0.01 : 1, metric.endsWith('MiB') ? 2 : undefined))}
      </div>
    </fieldset>
  </>}>
    <div className="spread flex-wrap" role="status">
      <h2 className="flex flex-wrap gap-x-4">
        <span className={rankClass[report.pcRank]}>PC {report.pcRank}</span>
        <span className={rankClass[report.questRank]}>Quest {report.questRank}</span>
      </h2>
      <StatusIndicator tone={report.targetMet ? 'ok' : 'warn'}>
        {input.targetPlatform === 'pc' ? 'PC' : 'Quest'} {input.targetRank} {report.targetMet ? '達成' : '未達'}
      </StatusIndicator>
    </div>
    <p className="text-muted-foreground">11 項目の推定です。PhysBone、画像メモリ、容量は SDK の実測値で補正してください。外部画像は集計対象外です。</p>
    <div className="shrink-0 overflow-x-auto">
      <table aria-label="PC・Quest ランク診断" className="whitespace-nowrap tabular-nums [&_tr>:not(:first-child)]:text-right [&_td]:py-1.5 [&_th]:py-1.5">
        <thead><tr><th>項目</th><th className="text-right">現在値</th><th className="text-right">目標上限</th><th>PC</th><th>Quest</th></tr></thead>
        <tbody>{report.metrics.map(m => <tr key={m.metric}>
          <th scope="row">{m.label}</th>
          <td className="text-right"><StatusIndicator tone={m.current > m.targetLimit ? 'warn' : 'ok'}>
            {displayMetric(m.metric, m.current)}
          </StatusIndicator></td>
          <td className="text-right">{displayMetric(m.metric, m.targetLimit)}</td>
          <td className={rankClass[m.pcRank]}>{m.pcRank}</td>
          <td className={rankClass[m.questRank]}>{m.questRank}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {report.reductionPlan.length > 0 && <details open>
      <summary className="cursor-pointer">削減プラン（{report.reductionPlan.length} 件）・最優先は {report.reductionPlan[0].label}</summary>
      <ol className="list-decimal space-y-2 pl-6 pt-2">
        {report.reductionPlan.map(s => <li key={s.metric}>
          <strong>{s.label} を {displayMetric(s.metric, s.delta)} 削減</strong>　{s.action}
          <span className="text-muted-foreground">（{s.recommendedTools.join(' / ')}）</span>
        </li>)}
      </ol>
    </details>}
    <Files files={files} actions={[{
      label: 'ZIP 保存', message: '3 ファイルを ZIP に保存しました',
      run: () => exportProjectZip(pkgStem, textEntries(files)),
    }, packageAction('AvatarOptimizer', pkgStem, () => textEntries(files))]} />
  </Split>
}

async function decodeAtlasImage(file: File): Promise<RgbaImage> {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name) || file.size > 16 * 1024 * 1024)
    throw new Error(file.name + ' は PNG・JPEG・WebP、各 16 MiB 以下で指定してください。')
  let bitmap: ImageBitmap | undefined
  try {
    bitmap = await createImageBitmap(file)
    if (bitmap.width > 8192 || bitmap.height > 8192 || bitmap.width * bitmap.height > 16_777_216)
      throw new Error('幅・高さは各 8192 px 以下、総画素数は 16,777,216 以下にしてください。')
    const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('描画領域を作成できませんでした。')
    ctx.drawImage(bitmap, 0, 0, width, height)
    return { width, height, rgba: ctx.getImageData(0, 0, width, height).data }
  } catch (error) {
    const detail = error instanceof Error ? error.message : ''
    throw new Error(file.name + ' を読み込めませんでした。' + detail, { cause: error })
  } finally {
    bitmap?.close()
  }
}

// Commit on blur so typing a label never triggers per-keystroke PNG compression.
function SlotName({ label, name, commit }: { label: string; name: string; commit: (name: string) => void }) {
  const [draft, setDraft] = useState<string>()
  return <input className="min-w-0 flex-1" aria-label={label + ' の名前'} value={draft ?? name}
    onChange={e => setDraft(e.target.value)}
    onKeyDown={e => {
      if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
      if (e.key === 'Escape') setDraft(undefined)
    }}
    onBlur={() => {
      if (draft !== undefined && draft !== name) commit(draft)
      setDraft(undefined)
    }} />
}

function AtlasEditor({ input, change }: Editor<AtlasPackInput>) {
  const picker = useRef<HTMLInputElement>(null)
  const [loading, setLoading] = useState(false)
  const { grid, atlasSize, padding, slots } = input
  const packed = useMemo(() => packTextureAtlas({ grid, atlasSize, padding, slots, atlasName: '' }),
    [grid, atlasSize, padding, slots])
  const url = useMemo(() => pngToDataUrl(packed.png), [packed])
  const atlasName = input.atlasName.trim() || 'TextureAtlas'
  const stem = unityPackageStem(atlasName, 'TextureAtlas')
  const filename = stem + '_Atlas.png'
  const files = generateAtlasUnityBundle({ ...packed, atlasName })
  const entries = () => [{ relativePath: filename, content: packed.png }, ...textEntries(files)]
  const { stats } = packed
  const f = fields(input, next => change(next.grid === grid ? next : normalizeAtlasInput(next)))
  const update = (index: number, patch: Partial<AtlasSlotInput>) =>
    change({ ...input, slots: slots.map((slot, i) => i === index ? { ...slot, ...patch } : slot) })
  const empty = slots.flatMap((slot, i) => slot.source.kind === 'empty' ? [i] : [])

  async function upload(images: File[]) {
    if (!images.length) return
    const targets = empty.length ? empty : slots.map((_, i) => i)
    if (images.length > targets.length) {
      fail(new Error(`一度に読み込める画像は ${targets.length} 枚までです。`))
      return
    }
    setLoading(true)
    try {
      const next = slots.slice()
      for (const [i, file] of images.entries()) {
        const index = targets[i]
        const image = await decodeAtlasImage(file)
        if (!picker.current) return
        next[index] = { ...next[index], name: file.name.replace(/\.[^.]+$/, ''), source: { kind: 'custom', image } }
      }
      change({ ...input, slots: next })
      toast(`${images.length} 枚を配置しました`)
    } catch (error) {
      if (picker.current) fail(error)
    } finally {
      if (picker.current) setLoading(false)
    }
  }

  return <Split controls={<fieldset disabled={loading} className="atlas-slots stack min-w-0" aria-busy={loading}>
    {preset(ATLAS_PRESETS, input, change, p => p.atlasName)}
    {f.text('atlasName', 'アトラス名')}
    {f.select('grid', 'グリッド', ['2x2', '4x4'])}
    <div className="grid grid-cols-2 gap-2">
      {f.select('atlasSize', 'サイズ (px)', [512, 1024, 2048])}
      {f.select('padding', '余白 (px)', [0, 2, 4, 8])}
    </div>
    <input ref={picker} hidden type="file" multiple accept=".png,.jpg,.jpeg,.webp" onChange={e => {
      const images = Array.from(e.target.files ?? [])
      e.target.value = ''
      void upload(images)
    }} />
    <button onClick={() => picker.current?.click()}><Plus />{loading ? '読み込み中…' : '画像をまとめて読み込む'}</button>
    <p className="text-xs text-muted-foreground text-balance">
      PNG・JPEG・WebP（各 16 MiB 以下）<br />
      {empty.length ? `空き ${empty.length} 枠に順番に配置します。` : '先頭から順番に上書きします。'}
    </p>
    {slots.map(({ id, name, source }, i) => {
      const label = `スロット ${i + 1}`
      return <div key={id} className="grid min-w-0 gap-2 rounded-control border border-border p-2">
        <div className="row">
          <span className="num">{i + 1}</span>
          <SlotName label={label} name={name} commit={name => update(i, { name })} />
          <button aria-label={label + ' をクリア'} disabled={source.kind === 'empty'}
            onClick={() => update(i, { source: { kind: 'empty' }, name: '' })}><Trash2 /></button>
        </div>
        <select className="min-w-0 w-full" aria-label={label + ' の画像'}
          value={source.kind === 'preset' ? source.presetIndex : source.kind}
          onChange={e => {
            const presetIndex = Number(e.target.value)
            update(i, { name: VRCHAT_TEXTURE_PRESETS[presetIndex]?.name ?? '',
              source: e.target.value === 'empty' ? { kind: 'empty' } : { kind: 'preset', presetIndex } })
          }}>
          <option value="empty">空き</option>
          {source.kind === 'custom' && <option value="custom" disabled>読込画像</option>}
          {VRCHAT_TEXTURE_PRESETS.map((p, index) => <option key={index} value={index}>{p.name}</option>)}
        </select>
      </div>
    })}
  </fieldset>}>
    <div className="spread flex-wrap tabular-nums" role="status">
      <h2>{stats.activeSlots ? `統合後の推定 DrawCall ${stats.drawCallBefore} → 1（${stats.drawCallReduction} 削減）` : '画像を追加してください'}</h2>
      <span>推定 VRAM　PC {stats.estimatedPcVramMiB.toFixed(2)} MiB / Quest {stats.estimatedQuestVramMiB.toFixed(2)} MiB</span>
    </div>
    <img src={url} alt={atlasName + ' のプレビュー'} width={atlasSize} height={atlasSize}
      className="mx-auto aspect-square h-auto w-full max-w-[min(42vh,32rem)] shrink-0 bg-surface-0 object-contain" />
    <Actions disabled={loading || !stats.activeSlots} actions={[
      packageAction('Atlas', stem, entries),
      { label: 'PNG 保存', message: filename + ' を保存しました', run: () => exportPngFile(filename, url) },
      { label: 'ZIP 保存', message: 'アトラスを保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
      { label: '3D Lab で試着', icon: <Box />, message: 'アトラスを 3D Lab に送りました',
        run: async () => tryOn({ kind: 'atlas', name: atlasName, width: atlasSize, height: atlasSize, rgba: new Uint8Array(packed.image.rgba) }) },
    ]} />
    <div className="shrink-0 overflow-x-auto">
      <table className="whitespace-nowrap tabular-nums [&_tr>:not(:first-child)]:text-right [&_td]:py-1.5 [&_th]:py-1.5">
        <caption className="text-left">Unity UV（左下原点） · 1 枠 {packed.innerSize} px</caption>
        <thead><tr>{['スロット', 'Offset X', 'Offset Y', 'Scale X', 'Scale Y'].map(label =>
          <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{packed.entries.map(({ id, name, kind, uv }, i) => <tr key={id}>
          <th scope="row">{i + 1} · {kind === 'empty' ? '空き' : name}</th>
          <td>{uv.offsetX.toFixed(4)}</td><td>{uv.offsetY.toFixed(4)}</td>
          <td>{uv.scaleX.toFixed(4)}</td><td>{uv.scaleY.toFixed(4)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <Files files={files} actions={[]} />
  </Split>
}


const shaderFamilyLabels = { liltoon: 'lilToon', poiyomi: 'Poiyomi', 'vrchat-mobile-toon': 'VRChat Mobile Toon Lit' }

function ShaderEditor({ input, change }: Editor<ShaderPresetInput>) {
  const f = fields(input, change)
  const quest = shaderDiagnostics(input)
  const { stem, files, baseColorPng } = useMemo(() => generateShaderPresetBundle(input), [input])
  const entries = (): UnityPackageEntry[] => [...textEntries(files), baseColorPng]
  const url = useMemo(() => {
    const { width, height, rgba } = renderShaderPreviewSphere(input)
    return pngToDataUrl(encodeRgbaToPng(width, height, rgba))
  }, [input])
  const features = quest.compatible ? [] : [
    input.outlineEnabled && 'Outline', input.rimEnabled && 'Rim',
    input.matcapEnabled && 'MatCap', input.emissionEnabled && 'Emission',
  ].filter(Boolean)
  const slider = (key: Keys<ShaderPresetInput, number>, label: string, min = 0, max = 1) =>
    <label className="field min-w-0">
      <span className="spread">{label}<span className="num shrink-0 tabular-nums">{input[key].toFixed(2)}</span></span>
      <input className="w-full cursor-pointer" type="range" min={min} max={max} step={0.01}
        aria-label={label} value={input[key]} onChange={e => change({ ...input, [key]: e.target.valueAsNumber })} />
    </label>
  return <Split controls={<div className="stack pb-6">
    {preset(SHADER_PRESETS, input, change, p => p.presetName)}
    {f.text('presetName', 'プリセット名')}
    {f.select('shaderFamily', 'シェーダー', ['liltoon', 'poiyomi', 'vrchat-mobile-toon'],
      Object.values(shaderFamilyLabels))}
    {f.check('questCompatible', 'Quest 互換性を確認')}
    {f.color('baseColorHex', 'ベース色', true)}
    {!quest.compatible && <>
      {f.color('shadowColorHex', '影色', true)}
      {slider('shadowBorder', '影の境界')}
      {slider('shadowBlur', 'ぼかし')}
      {f.check('outlineEnabled', '輪郭線')}
      {input.outlineEnabled && <>
        {f.color('outlineColorHex', '輪郭色', true)}
        {slider('outlineWidth', '太さ (cm)', 0, 0.5)}
      </>}
      {f.check('rimEnabled', 'リムライト')}
      {input.rimEnabled && <>
        {f.color('rimColorHex', 'リム色', true)}
        {slider('rimBorder', 'リム境界')}
        {slider('rimPower', '指数', 0.5, 8)}
      </>}
      {f.check('matcapEnabled', 'MatCap')}
      {input.matcapEnabled && <>
        {f.color('matcapTintHex', 'MatCap 色', true)}
        {slider('matcapBlend', 'ブレンド')}
      </>}
      {f.check('emissionEnabled', '発光')}
      {input.emissionEnabled && <>
        {f.color('emissionColorHex', '発光色', true)}
        {slider('emissionStrength', '発光強度', 0, 5)}
      </>}
    </>}
  </div>}>
    <h2>マテリアルプレビュー</h2>
    <div className="grid items-center gap-3 md:grid-cols-[min(45%,16rem)_minmax(0,1fr)]">
      <img src={url} alt={input.presetName + ' の球体プレビュー'} width={256} height={256}
        className="mx-auto aspect-square h-auto max-w-full" />
      <div role="status" className="min-w-0 space-y-2 rounded border bg-surface-0 p-3">
        <div className="spread flex-wrap">
          <h3>{shaderFamilyLabels[input.shaderFamily]}</h3>
          <StatusIndicator tone={quest.compatible ? 'ok' : 'warn'}>
            {quest.compatible ? 'Quest 互換' : 'PC 専用'}
          </StatusIndicator>
        </div>
        <p className="text-sm text-muted-foreground">追加機能 {features.length ? features.join(' · ') : 'なし'}</p>
        {[...quest.warnings, ...quest.notes].map(note => <p key={note} className="text-sm wrap-anywhere">{note}</p>)}
      </div>
    </div>
    <Actions actions={[
      packageAction('Shaders', stem, entries),
      { label: 'ZIP 保存', message: 'プリセットを保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
      { label: 'プレビュー PNG 保存', message: 'プレビューを保存しました', run: () => exportPngFile(stem + '_Preview.png', url) },
    ]} />
    <Files files={files} actions={[]} />
  </Split>
}

const udonLabels = {
  'mirror-toggle': 'ミラー切替', 'teleport-pad': 'テレポート', 'synced-pickup': '同期ピックアップ',
  'master-lock': 'ドアロック', 'join-board': '入退室ボード', 'bgm-toggle': 'BGM 切替',
}

export function UdonEditor({ input, change }: Editor<UdonSharpInput>) {
  const { template } = input
  const f = fields(input, change)
  const { stem, files, diagnostics } = useMemo(() => generateUdonSharpBundle(input), [input])
  const entries = () => textEntries(files)
  const slider = (key: Keys<UdonSharpInput, number>, label: string, min = 0, max = 1, step = 0.01) =>
    <label className="field min-w-0">
      <span className="spread">{label}<span className="num tabular-nums">{input[key]}</span></span>
      <input className="w-full cursor-pointer" type="range" min={min} max={max} step={step}
        aria-label={label} value={input[key]} onChange={e => change({ ...input, [key]: e.target.valueAsNumber })} />
    </label>
  return <Split controls={<div className="stack pb-6">
    <label className="field">テンプレート
      <select value={template} onChange={e => change(UDON_PRESETS[e.target.selectedIndex])}>
        {UDON_PRESETS.map(p => <option key={p.template} value={p.template}>{udonLabels[p.template]}</option>)}
      </select>
    </label>
    {f.text('gimmickName', 'ギミック名')}
    {template !== 'join-board' && f.text('interactionText', '操作テキスト')}
    {(template === 'mirror-toggle' || template === 'bgm-toggle') && <>
      {f.select('syncMode', '同期モード', ['none', 'manual'], ['ローカル', 'Manual（全員）'])}
      {f.check('defaultOn', '初期状態をオンにする')}
    </>}
    {template === 'mirror-toggle' && f.check('highQuality', 'High を追加')}
    {template === 'teleport-pad' && slider('cooldownSeconds', '待ち時間（秒）', 0, 60, 0.1)}
    {template === 'master-lock' && <>
      {f.check('defaultOn', '開始時に施錠')}
      <label className="field">許可する表示名（1 行に 1 人）
        <textarea rows={4} value={input.allowedDisplayNames.join('\n')}
          onChange={e => change({ ...input, allowedDisplayNames: e.target.value.split('\n') })} />
      </label>
    </>}
    {template === 'join-board' && <>
      {f.text('message', '見出し')}
      {slider('maxLines', '履歴の行数', 3, 30, 1)}
    </>}
    {template === 'bgm-toggle' && <>
      {slider('volume', '初期音量')}
      {slider('volumeStep', '音量の刻み')}
    </>}
  </div>}>
    <div role="status" className="min-w-0 space-y-2 rounded border bg-surface-0 p-3">
      <div className="spread flex-wrap">
        <h3>{udonLabels[template]}</h3>
        <StatusIndicator tone={diagnostics.questCompatible ? 'ok' : 'warn'}>
          {diagnostics.questCompatible ? 'Quest 互換' : 'Quest 要確認'}
        </StatusIndicator>
      </div>
      <p className="text-sm">同期 {diagnostics.syncMode === 'manual' ? 'Manual' : 'なし（ローカル）'} · 推定同期量 {diagnostics.estimatedSyncBytes} B</p>
      {diagnostics.warnings.map(note => <p key={note} className="text-sm text-warning">注意　{note}</p>)}
      {diagnostics.notes.map(note => <p key={note} className="text-sm text-muted-foreground">{note}</p>)}
    </div>
    <Actions actions={[
      packageAction('UdonSharp', stem, entries),
      { label: 'ZIP 保存', message: 'ギミックを保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
    ]} />
    <Files files={files} actions={[]} />
  </Split>
}

const outfitTools = { Split, Files, fields, preset, nextName, packageAction, textEntries }
export type OutfitEditorProps = Editor<(typeof OUTFIT_SWAP_PRESETS)[number]> & { tools: typeof outfitTools }

const contactTools = {
  Split, Files, fields, preset, nextName, packageAction, textEntries,
  openOsc: (contactDesignDraft: ContactDesignSpec, oscGimmickPad: ReturnType<typeof buildContactOscPad>) =>
    app().openVrchatAssetOsc(oscGimmickPad, { mode: 9, draft: contactDesignDraft }),
}
export type ContactEditorProps = Editor<ContactDesignSpec> & { tools: typeof contactTools }

const fxExpressionTools = {
  Split, Files, fields, preset, nextName, packageAction, textEntries,
  openOsc: (fxExpressionDraft: FxExpressionDesignSpec, oscGimmickPad: ReturnType<typeof buildFxExpressionOscPad>) =>
    app().openVrchatAssetOsc(oscGimmickPad, { mode: 10, draft: fxExpressionDraft }),
}
export type FxExpressionEditorProps = Editor<FxExpressionDesignSpec> & { tools: typeof fxExpressionTools }

const constraintTools = {
  Split, Files, fields, preset, nextName, packageAction, textEntries,
  openOsc: (constraintDesignDraft: ConstraintDesignSpec, oscGimmickPad: ReturnType<typeof buildConstraintOscPad>) =>
    app().openVrchatAssetOsc(oscGimmickPad, { mode: 11, draft: constraintDesignDraft }),
}
export type ConstraintEditorProps = Editor<ConstraintDesignSpec> & { tools: typeof constraintTools }

const playerDataTools = { Split, Files, fields, preset, nextName, packageAction, textEntries }
export type PlayerDataEditorProps = Editor<PlayerDataSpec> & { tools: typeof playerDataTools }

const modes = ['テクスチャ・アイコン', 'アバターギミック', 'ワールド・Unity 素材', '3D プロップ GLB', 'アバターランク診断・最適化', 'テクスチャアトラス', 'シェーダープリセット', 'UdonSharp (U#)', '衣装・マテリアル切替', 'Contact 設計', '表情・ハンドサイン', 'VRC Constraint', 'Udon PlayerData', 'マテリアル・Shader 一括監査']
const assetCategories = [
  { id: 'all', label: 'すべて' },
  { id: 'material', label: '素材・見た目' },
  { id: 'avatar', label: 'アバター' },
  { id: 'world', label: 'ワールド' },
] as const
type AssetCategory = (typeof assetCategories)[number]['id']
const assetCategoryModes: Record<Exclude<AssetCategory, 'all'>, readonly number[]> = {
  material: [0, 3, 5, 6, 13],
  avatar: [1, 4, 8, 9, 10, 11],
  world: [2, 7, 12],
}
export function VrchatAssetStudioPanel() {
  const draft = useAppStore(s => s.studio.avatarGimmickDraft)
  const contactDraft = useAppStore(s => s.studio.contactDesignDraft)
  const fxDraft = useAppStore(s => s.studio.fxExpressionDraft)
  const constraintDraft = useAppStore(s => s.studio.constraintDesignDraft)
  const playerDataDraft = useAppStore(s => s.studio.playerDataDraft)
  const restoredMode = useAppStore(s => s.studio.vrchatAssetMode)
  const [mode, select] = useState(restoredMode ?? (playerDataDraft ? 12 : constraintDraft ? 11 : fxDraft ? 10 : contactDraft ? 9 : draft ? 1 : 0))
  const [category, setCategory] = useState<AssetCategory>('all')
  const selectMode = (next: number) => {
    select(next)
    app().setStudio({ vrchatAssetMode: next })
  }
  useEffect(() => {
    if (restoredMode === undefined) return
    select(restoredMode)
    setCategory(cur => cur === 'all' || assetCategoryModes[cur].includes(restoredMode) ? cur : 'all')
  }, [restoredMode])
  const chooseCategory = (next: AssetCategory) => {
    setCategory(next)
    if (next !== 'all' && !assetCategoryModes[next].includes(mode)) selectMode(assetCategoryModes[next][0])
  }
  const visibleModes = category === 'all'
    ? modes.map((label, i) => ({ label, i }))
    : assetCategoryModes[category].map(i => ({ label: modes[i], i }))
  const [texture, setTexture] = useState<VrchatTextureInput>(VRCHAT_TEXTURE_PRESETS[0])
  const setAvatar = (avatarGimmickDraft: AvatarGimmickSpec) => app().setStudio({ avatarGimmickDraft })
  const setContact = (contactDesignDraft: ContactDesignSpec) => app().setStudio({ contactDesignDraft })
  const setFxExpression = (fxExpressionDraft: FxExpressionDesignSpec) => app().setStudio({ fxExpressionDraft })
  const setConstraintDesign = (constraintDesignDraft: ConstraintDesignSpec) => app().setStudio({ constraintDesignDraft })
  const setPlayerData = (playerDataDraft: PlayerDataSpec) => app().setStudio({ playerDataDraft })
  const [world, setWorld] = useState(WORLD_PACK_PRESETS[0])
  const [rank, setRank] = useState(AVATAR_RANK_PRESETS[0])
  const [udon, setUdon] = useState(UDON_PRESETS[0])
  const [outfit, setOutfit] = useState(OUTFIT_SWAP_PRESETS[0])
  const [shader, setShader] = useState(SHADER_PRESETS[0])
  const [atlas, setAtlas] = useState(ATLAS_PRESETS[0])
  const [prop, setProp] = useState(PROP_GLB_PRESETS[0])
  return <UnityTarget>
    <div className="column min-w-0 shrink-0 gap-2">
      <div className="segmented max-w-full flex-wrap" role="group" aria-label="素材カテゴリ">
        {assetCategories.map(({ id: categoryId, label }) => <button key={categoryId} type="button"
          aria-pressed={category === categoryId} onClick={() => chooseCategory(categoryId)}>{label}</button>)}
      </div>
      <div className="row min-w-0 shrink-0 flex-wrap p-1" role="group" aria-label="素材の種類">
        {visibleModes.map(({ label, i }) => <button key={label} type="button" aria-pressed={mode === i}
          className="max-w-full whitespace-normal aria-pressed:border-accent aria-pressed:text-accent"
          onClick={() => selectMode(i)}>{label}</button>)}
      </div>
    </div>
    {mode === 0 && <Textures input={texture} change={setTexture} />}
    {mode === 1 && <AvatarEditor input={draft ?? AVATAR_GIMMICK_PRESETS[0]} change={setAvatar} />}
    {mode === 2 && <WorldEditor input={world} change={setWorld} />}
    {mode === 3 && <PropEditor input={prop} change={setProp} />}
    {mode === 4 && <AvatarRankEditor input={rank} change={setRank} />}
    {mode === 5 && <AtlasEditor input={atlas} change={setAtlas} />}
    {mode === 6 && <ShaderEditor input={shader} change={setShader} />}
    {mode === 7 && <UdonEditor input={udon} change={setUdon} />}
    {mode === 8 && <VrchatOutfitSwapEditor input={outfit} change={setOutfit} tools={outfitTools} />}
    {mode === 9 && <VrchatContactsEditor input={contactDraft ?? CONTACT_DESIGN_PRESETS[0]} change={setContact} tools={contactTools} />}
    {mode === 10 && <VrchatFxExpressionsEditor input={fxDraft ?? FX_EXPRESSION_PRESETS[0]} change={setFxExpression} tools={fxExpressionTools} />}
    {mode === 11 && <VrchatConstraintsEditor input={constraintDraft ?? CONSTRAINT_DESIGN_PRESETS[0]} change={setConstraintDesign} tools={constraintTools} />}
    {mode === 12 && <VrchatPlayerDataEditor input={playerDataDraft ?? PLAYER_DATA_PRESETS[0]} change={setPlayerData} tools={playerDataTools} />}
    {mode === 13 && <VrchatMaterialAuditEditor />}
  </UnityTarget>
}
