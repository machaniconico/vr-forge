import { useEffect, useRef, useState } from 'react'
import { Check, Save, TriangleAlert } from 'lucide-react'
import { FileDrop } from '@/components/ui/FileDrop'
import { app, fail, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import { auditModel, performanceRanks, type PerformanceRank } from '@/core/vrmAudit'
import { createAuditSample, loadAuditModel, type AuditedModel } from './modelAuditScene'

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

export function ModelAuditMode({ onModel, onLoading, recording, initialSample }: {
  onModel: (model: AuditedModel) => void
  onLoading: (loading: boolean) => void
  recording: boolean
  initialSample: boolean
}) {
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
    if (initialSample) void load()
    return () => {
      active.current = false
      owned.current?.release()
      owned.current = undefined
    }
  }, [])
  async function load(file?: File) {
    if (pending.current || recording) return
    pending.current = true
    setLoading(true)
    onLoading(true)
    setError('')
    let next: AuditedModel | undefined
    try {
      next = file ? await loadAuditModel(file) : createAuditSample()
      if (!active.current) return
      onModel(next)
      owned.current?.release()
      owned.current = next
      setModel(next)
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
        内蔵テストアバターを読み込む
      </button>
    </FileDrop>
    {loading && <p role="status">モデルを読み込み中</p>}
    {error && <p role="alert" className="row text-destructive"><TriangleAlert />{error}</p>}
    {model && result && <>
      <h3 className="wrap-anywhere">{model.name}</h3>
      <RankBadge label="VRChat PC" rank={result.pc.rank} />
      <RankBadge label="Quest (Android)" rank={result.quest.rank} />
      <p className="text-sm text-muted-foreground">形状と RGBA8 換算からの推定です。Unity 固有コンポーネントや圧縮後の容量は SDK で確認できます。</p>
      <button type="button" className="self-start" disabled={saving} onClick={() => void save()}>
        <Save />{saving ? '保存中' : '監査結果をベンチマーク保存'}
      </button>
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
    </>}
  </section>
}
