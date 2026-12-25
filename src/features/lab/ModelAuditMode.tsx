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

function ModelDetails({ model, invalidate }: { model: AuditedModel; invalidate: () => void }) {
  const { textureDetails, textureTotals, boneDetails, blendShapeNames, springBone } = model.stats
  const targets = useMemo(() => {
    const entries = new Map<string, { weights: number[]; index: number }[]>()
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
  const limit = 64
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
      {!blendShapeNames?.length ? <p>モーフターゲットがありません。</p> : <>
        {blendShapeNames.length > limit && <p>先頭 {limit} 件を表示中</p>}
        {blendShapeNames.slice(0, limit).map(name => {
          const bindings = targets.get(name)
          if (!bindings?.length) return null
          const first = bindings[0]
          return <label className="field" key={name}>{name}
            <input type="range" min={0} max={1} step={0.01} defaultValue={first.weights[first.index]}
              onChange={event => {
                for (const { weights, index } of bindings) weights[index] = +event.target.value
                invalidate()
              }} />
          </label>
        })}
      </>}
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
      disabled={loading || recording} onFile={load}>
      <button type="button" className="min-h-11" disabled={loading || recording} onClick={() => void load()}>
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
