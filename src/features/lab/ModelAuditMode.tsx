import { AssetOptimizerPanel } from './AssetOptimizerPanel'
import type { Mesh } from 'three'
import { PreviewPanel } from './PreviewPanel'
import { useMemo, useEffect, useRef, useState } from 'react'
import { Check, Save, TriangleAlert } from 'lucide-react'
import { FileDrop } from '@/components/ui/FileDrop'
import { app, fail, toast } from '@/components/ui/common'
import { errorMessage, formatBytes } from '@/core/display'
import { morphEntries, auditModel, performanceRanks, type PerformanceRank } from '@/core/vrmAudit'
import { useAppStore, type LabPreviewAsset } from '@/store/useAppStore'
import { applyModelWireframe, createAuditSample, createMaterialTryOnModel, loadAuditModel, type AuditedModel } from './modelAuditScene'

import { buildFxExpressionState, detectVisemeCoverage, EXPRESSION_PRESETS, matchExpressionPreset, type FxState } from '@/core/vrchatExpressions'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { MODEL_AUDIT_CATEGORY } from '@/data/catalog'

const sourceUrl = 'https://creators.vrchat.com/avatars/avatar-performance-ranking-system/'
const format = (value: number) => value.toLocaleString('ja-JP', { maximumFractionDigits: 2 })

function RankBadge({ label, rank }: { label: string; rank: PerformanceRank }) {
  const optimal = rank === 'Excellent'
  const Icon = optimal ? Check : TriangleAlert
  return <div className="spread flex-wrap gap-2">
    <span>{label}</span>
    <strong className={'row num rounded-chip border border-border px-2 py-1 ' + (optimal ? 'text-success' : 'text-warning')}>
      <Icon aria-hidden="true" />{rank}
    </strong>
  </div>
}

type MorphTargets = Map<string, { weights: number[]; index: number }[]>
const vowelTests = [['あ', 'aa'], ['い', 'ih'], ['う', 'ou'], ['え', 'E'], ['お', 'oh']]

function ExpressionControls({ targets, avatarName, invalidate }: {
  targets: MorphTargets; avatarName: string; invalidate: () => void
}) {
  const names = useMemo(() => [...targets.keys()], [targets])
  const coverage = useMemo(() => detectVisemeCoverage(names), [names])
  const presets = useMemo<FxState[]>(() => EXPRESSION_PRESETS.map(({ id, label }, gestureIndex) => ({
    gestureIndex, name: label, weights: matchExpressionPreset(names, id),
  })), [names])
  const [slots, setSlots] = useState(() => [...presets, { gestureIndex: 7, name: 'カスタム', weights: {} }])
  const [slot, setSlot] = useState(7)
  const [busy, setBusy] = useState('')
  const [current, setCurrent] = useState(() => Object.fromEntries(names.map(name => {
    const first = targets.get(name)![0]
    return [name, first.weights[first.index] ?? 0]
  })))

  function apply(values: Record<string, number>) {
    const next: Record<string, number> = Object.create(null)
    for (const [name, bindings] of targets) {
      next[name] = Object.hasOwn(values, name) ? values[name] : 0
      for (const { weights, index } of bindings) weights[index] = next[name]
    }
    setCurrent(next)
    invalidate()
  }

  function record() {
    const weights = Object.fromEntries(Object.entries(current).filter(([, value]) => value > 0))
    setSlots(slots.map(s => s.gestureIndex === slot ? { ...s, name: 'カスタム', weights } : s))
    toast(`FX スロット ${slot} に表情を記録しました`)
  }

  async function save(kind: 'package' | 'json') {
    setBusy(kind)
    try {
      const files = buildFxExpressionState(avatarName, slots, names)
      if (kind === 'json') {
        const json = files[1]
        if (await exportTextFile(json.filename, json.content)) toast('FX JSON を保存しました')
      } else {
        const stem = unityPackageStem(avatarName, 'AvatarFX')
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder: 'Assets/VRForge/Expressions/' + stem })
        if (await exportUnityPackage(stem + '_FxExpressions.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
      }
    } catch (cause) { fail(cause) }
    finally { setBusy('') }
  }

  const empty = !slots.some(s => Object.keys(s.weights).length)
  const sharedVisemes = Object.values(coverage.matched).filter(name =>
    name && slots.some(s => Object.hasOwn(s.weights, name)))
  return <div className="stack min-w-0">
    <div className="actions" role="group" aria-label="表情プリセット">
      {presets.map(({ gestureIndex, name, weights }) =>
        <button key={name} disabled={gestureIndex !== 0 && !Object.keys(weights).length}
          onClick={() => apply(weights)}>{name}</button>)}
    </div>
    <details>
      <summary><strong className="num rounded-chip border border-border px-2 py-1">
        リップシンク対応: {coverage.coverageCount} / {coverage.total}
      </strong></summary>
      <p>{coverage.missing.length ? '未検出　' + coverage.missing.join('、') : '全口形を検出しました。'}</p>
    </details>
    <div className="actions" role="group" aria-label="口形テスト">
      {vowelTests.map(([label, id]) => {
        const name = coverage.matched[id]
        return <button key={id} disabled={!name} onClick={() => name && apply({ [name]: 1 })}>{label}</button>
      })}
      <button onClick={() => apply({})}>すべてリセット</button>
    </div>
    <details>
      <summary>BlendShape を調整（{names.length}）</summary>
      {names.length > 64 && <p>先頭 64 件を表示中</p>}
      {names.slice(0, 64).map(name => <label className="field" key={name}>{name}
        <input type="range" min={0} max={1} step={0.01} value={current[name]}
          onChange={event => {
            const value = +event.target.value
            for (const { weights, index } of targets.get(name)!) weights[index] = value
            setCurrent({ ...current, [name]: value })
            invalidate()
          }} />
      </label>)}
    </details>
    <label className="field">FX スロット（GestureLeft / GestureRight 共通）
      <select value={slot} onChange={event => setSlot(+event.target.value)}>
        {slots.slice(1).map(s => <option key={s.gestureIndex} value={s.gestureIndex}>
          {s.gestureIndex}　{s.name}（{Object.keys(s.weights).length} 件）
        </option>)}
      </select>
    </label>
    <div className="actions">
      <button onClick={record}>現在の表情を FX スロットへ記録</button>
      <button onClick={() => apply(slots[slot].weights)}>記録を再生</button>
    </div>
    <p className="text-muted-foreground">記録すると選択中のスロットを上書きします。両手の入力時は右手が優先されます。
      {empty && '書き出すには表情を調整して記録してください。'}</p>
    {!!sharedVisemes.length && <p className="text-warning">
      FX とリップシンクで同じ口形を使うと干渉することがあります。共有中の口形　{sharedVisemes.join('、')}
    </p>}
    <div className="actions">
      <button className="primary" disabled={empty || !!busy} onClick={() => void save('package')}>
        {busy === 'package' ? '保存中' : '.unitypackage 保存'}
      </button>
      <button disabled={empty || !!busy} onClick={() => void save('json')}>
        {busy === 'json' ? '保存中' : 'FX JSON 保存'}
      </button>
    </div>
  </div>
}

function ModelDetails({ model, invalidate }: { model: AuditedModel; invalidate: () => void }) {
  const { textureDetails, textureTotals, boneDetails, blendShapeNames, springBone } = model.stats
  const targets = useMemo(() => {
    const entries: MorphTargets = new Map()
    model.scene.traverse(object => {
      const mesh = object as Mesh
      if (!mesh.isMesh || !mesh.morphTargetInfluences) return
      for (const [name, index] of morphEntries(mesh)) {
        if (!entries.has(name)) entries.set(name, [])
        entries.get(name)!.push({ weights: mesh.morphTargetInfluences, index })
      }
    })
    return entries
  }, [model])
  const cells = (row: NonNullable<typeof textureTotals>) =>
    [row.rgba8Bytes, row.bc7Bytes, row.astc4x4Bytes, row.astc6x6Bytes].map((value, i) => <td key={i}>{formatBytes(value)}</td>)
  return <div className="text-sm wrap-anywhere">
    <details><summary>テクスチャ別 VRAM 推定（{model.stats.textures}）</summary>
      {textureDetails?.length ? <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="推定容量">
        <table className="num whitespace-nowrap">
          <thead><tr>{['名前 / px', 'RGBA8', 'BC7', 'ASTC 4×4', 'ASTC 6×6'].map(title => <th scope="col" key={title}>{title}</th>)}</tr></thead>
          <tbody>{textureDetails.map((row, i) => <tr key={i}>
            <th scope="row">{row.name}<br />{row.width} × {row.height}</th>{cells(row)}
          </tr>)}</tbody>
          {textureTotals && <tfoot><tr><th scope="row">合計</th>{cells(textureTotals)}</tr></tfoot>}
        </table>
      </div> : <p>推定できるテクスチャがありません。</p>}
      <p>ミップマップ生成時は 4/3 倍で推定します。寸法不明の画像は一覧から除外し、合計を非表示にします。</p>
    </details>
    {boneDetails && <details><summary>ボーン階層・Humanoid チェック</summary>
      <p>最大深度 {boneDetails.maxDepth}（ルートは 0）</p>
      <p>名前・VRM 割り当てから検出 {boneDetails.total - boneDetails.missing.length} / {boneDetails.total}（{format(boneDetails.coverage * 100)}%）</p>
      {!!boneDetails.missing.length && <p className="text-warning">未検出　{boneDetails.missing.join('、')}</p>}
      <p>ボーン一覧　{boneDetails.names.map(name => name || '名称なし').join('、') || 'なし'}</p>
    </details>}
    <details><summary>BlendShape プレビュー（{blendShapeNames?.length ?? 0}）</summary>
      {targets.size ? <ExpressionControls targets={targets} avatarName={model.name} invalidate={invalidate} />
        : <p>モーフターゲットがありません。</p>}
    </details>
    <details><summary>SpringBone 揺れ物統計</summary>
      {springBone?.version ? <p>VRM {springBone.version}　チェーン {springBone.chains} / ジョイント {springBone.joints} / コライダー {springBone.colliders}
        {springBone.version === '0.x' && '（ボーングループと登録ルートを集計）'}</p> : <p>SpringBone 拡張がありません。</p>}
    </details>
  </div>
}

export function ModelAuditMode({ invalidate, onModel, onLoading, recording, initialSample }: {
  invalidate: () => void
  onModel: (model: AuditedModel) => void
  onLoading: (loading: boolean) => void
  recording: boolean
  initialSample: boolean
}) {
  const asset = useAppStore(state => state.labPreviewAsset)
  const lastSeq = useRef<number | undefined>(undefined)
  const [previewKind, setPreviewKind] = useState<LabPreviewAsset['kind']>()
  const [wireframe, setWireframe] = useState(false)
  const [model, setModel] = useState<AuditedModel>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [platform, setPlatform] = useState<'pc' | 'quest'>('quest')
  const active = useRef(false)
  const pending = useRef(false)
  const owned = useRef<AuditedModel>(undefined)
  useEffect(() => {
    active.current = true
    if (initialSample && !asset) void load()
    return () => {
      active.current = false
      owned.current?.release()
      owned.current = undefined
      if (!pending.current) lastSeq.current = undefined
    }
  }, [])
  useEffect(() => {
    if (!asset || asset.seq === lastSeq.current || pending.current || recording) return
    lastSeq.current = asset.seq
    const file = asset.kind === 'glb'
      ? new File([new Uint8Array(asset.bytes)], asset.name, { type: 'model/gltf-binary' })
      : undefined
    void load(file, asset)
    if (app().labPreviewAsset?.seq === asset.seq) app().setLabPreviewAsset(null)
  }, [asset, loading, recording])

  async function load(file?: File, preview?: LabPreviewAsset) {
    if (pending.current || recording) return
    pending.current = true
    setLoading(true)
    onLoading(true)
    setError('')
    let next: AuditedModel | undefined
    try {
      next = file ? await loadAuditModel(file)
        : preview && preview.kind !== 'glb' ? createMaterialTryOnModel(preview) : createAuditSample()
      if (!active.current) return
      onModel(next)
      owned.current?.release()
      owned.current = next
      setModel(next)
      setPreviewKind(preview?.kind)
      setWireframe(false)
    } catch (cause) {
      if (active.current) setError(errorMessage(cause, 'モデルを読み込めませんでした。'))
    } finally {
      if (next && owned.current !== next) next.release()
      pending.current = false
      if (active.current) {
        setLoading(false)
        onLoading(false)
      }
    }
  }
  const result = model && auditModel(model.stats)
  async function save() {
    if (!model || !result || saving) return
    setSaving(true)
    try {
      const stats = model.stats
      app().saveBenchmark({
        id: crypto.randomUUID(), createdAt: new Date().toISOString(), title: 'モデル監査 / ' + model.name,
        headsetId: app().selectedHeadsetId, category: MODEL_AUDIT_CATEGORY, source: 'model-audit',
        inputs: { model: model.name, pcRank: result.pc.rank, questRank: result.quest.rank, sample: model.sample },
        beforeMetrics: {},
        afterMetrics: {
          '三角形': stats.triangles, 'メッシュ': stats.meshes, 'スキンメッシュ': stats.skinnedMeshes,
          'マテリアル': stats.materials, 'マテリアルスロット': stats.materialSlots ?? stats.materials,
          'テクスチャ': stats.textures, '最大テクスチャ辺 px': stats.maxTextureSize, 'ボーン': stats.bones,
          'ブレンドシェイプ': stats.blendShapes, '高さ m': stats.heightMeters,
          ...(!model.sample ? { 'ファイルサイズ bytes': stats.fileSizeBytes } : {}),
          ...(stats.textureMemoryBytes === undefined ? {} : { 'テクスチャメモリ推定 MiB': stats.textureMemoryBytes / 1024 ** 2 }),
        },
        notes: 'GLB / VRM からの推定 Rank。PC ' + result.pc.rank + ' / Quest ' + result.quest.rank + '。',
      })
      await app().savePersistence()
      if (!app().persistenceError) toast('ベンチマークを保存しました', true)
    } catch (cause) { fail(cause) } finally { setSaving(false) }
  }
  return <section className="stack min-w-0">
    <FileDrop label="監査するモデル" hint="GLB / VRM をドロップ（最大 100 MB）" accept=".glb,.vrm"
      stacked disabled={loading || recording} onFile={load}>
      <button type="button" className="min-h-11 whitespace-normal" disabled={loading || recording} onClick={() => void load()}>
        {previewKind ? '内蔵モデルに戻す' : '内蔵テストアバターを読み込む'}
      </button>
    </FileDrop>
    {loading && <p role="status">モデルを読み込み中</p>}
    {error && <p role="alert" className="row text-destructive"><TriangleAlert />{error}</p>}
    <PreviewPanel file={model?.file} loading={loading} />
    {model && result && <>
      {previewKind ? <p role="status" className="wrap-anywhere">
        {{ glb: 'GLB', pbr: 'PBR', matcap: 'MatCap', atlas: 'アトラス', 'toon-ramp': 'Toon Ramp' }[previewKind]} 試着中　{model.name}
      </p> : <h3 className="wrap-anywhere">{model.name}</h3>}
      <label className="row">
        <input type="checkbox" checked={wireframe} onChange={event => {
          const enabled = event.target.checked
          applyModelWireframe(model, enabled)
          setWireframe(enabled)
          invalidate()
        }} />
        ワイヤーフレーム表示
      </label>
      <RankBadge label="VRChat PC" rank={result.pc.rank} />
      <RankBadge label="Quest (Android)" rank={result.quest.rank} />
      <p className="text-sm text-muted-foreground">形状と RGBA8 換算からの推定です。Unity 固有コンポーネントや圧縮後の容量は SDK で確認できます。</p>
      <button type="button" className="self-start" disabled={saving} onClick={() => void save()}>
        <Save />{saving ? '保存中' : '監査結果をベンチマーク保存'}
      </button>
      <ModelDetails key={model.scene.uuid} model={model} invalidate={invalidate} />
      <label className="spread flex-wrap">項目別しきい値
        <select value={platform} onChange={event => setPlatform(event.target.value as typeof platform)}>
          <option value="pc">PC</option><option value="quest">Quest</option>
        </select>
      </label>
      <div className="overflow-x-auto">
        <table className="num text-sm">
          <thead><tr>{['項目', '値', 'Rank', ...performanceRanks.slice(0, 4)].map(name =>
            <th key={name} scope="col">{name}</th>)}</tr></thead>
          <tbody>{result[platform].items.map(item => <tr key={item.label}>
            <th scope="row">{item.label}</th><td>{format(item.value)}</td><td>{item.rank}</td>
            {item.limits.map((limit, i) => <td key={performanceRanks[i]}>{format(limit)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">Poor の上限を超える項目は Very Poor。</p>
      <dl className="lab-stats num">{[
        ['メッシュ合計', format(model.stats.meshes)], ['マテリアル種類', format(model.stats.materials)],
        ['テクスチャ', format(model.stats.textures)], ['最大テクスチャ辺', format(model.stats.maxTextureSize) + ' px'],
        ['ブレンドシェイプ', format(model.stats.blendShapes)], ['ファイルサイズ', model.sample ? '手続き生成' : format(model.stats.fileSizeBytes) + ' bytes'],
        ...(model.stats.textureMemoryBytes === undefined ? [['テクスチャメモリ', '寸法を取得できません']] : []),
      ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <h3>改善提案</h3>
      {result[platform].bottlenecks.length > 0 || result.advice.length > 0 ?
        <ul className="list-disc ps-5 text-sm">
          {Array.from(new Set([...result[platform].bottlenecks.map(item => item.advice), ...result.advice])).map(advice =>
            <li key={advice}>{advice}</li>)}
        </ul> : <p>確認できたすべての項目が Excellent の範囲内です。</p>}
      <a className="text-sm underline" href={sourceUrl} target="_blank" rel="noreferrer">VRChat 公式 Performance Rank 表</a>
      {model.bytes && <AssetOptimizerPanel key={"optimizer-" + model.scene.uuid} audit={model.stats}
        fileName={model.name} bytes={model.bytes} disabled={loading || recording} />}
    </>}
  </section>
}
