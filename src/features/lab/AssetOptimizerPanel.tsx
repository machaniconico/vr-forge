import { useEffect, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, fail, toast } from '@/components/ui/common'
import { errorMessage, formatBytes } from '@/core/display'
import { download } from '@/lib/tauriBridge'
import type { ModelStats } from '@/core/vrmAudit'
import {
  OPTIMIZE_TARGETS, buildOptimizeCliCommand, optimizeGlbInBrowser, simulateAssetOptimization,
  textureFormats, type OptimizeOptions, type OptimizeTargetId,
} from '@/core/assetOptimizer'

function preset(target: OptimizeTargetId): OptimizeOptions {
  const { maxTextureSize, format } = OPTIMIZE_TARGETS[target]
  return { target, maxTextureSize, format }
}

export function AssetOptimizerPanel({ audit, fileName, bytes, disabled }: {
  audit: ModelStats
  fileName: string
  bytes: Uint8Array
  disabled: boolean
}) {
  const [options, setOptions] = useState(() => preset('quest-standalone'))
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const sim = simulateAssetOptimization(audit, options)
  const complete = sim.textures.length === audit.textures
  const within = sim.afterBytes <= sim.budgetBytes
  const vrm = /\.vrm$/i.test(fileName)
  const png = vrm || options.format === 'rgba8'
  const command = buildOptimizeCliCommand(fileName, options)
  function change(next: OptimizeOptions) {
    setOptions(next)
    setResult('')
    setError('')
  }
  async function save() {
    if (busy || disabled) return
    setBusy(true)
    setResult('')
    setError('')
    try {
      const { bytes: output, beforeBytes, afterBytes } = await optimizeGlbInBrowser(bytes, {
        maxTextureSize: options.maxTextureSize, outputMime: png ? 'image/png' : 'image/webp', quality: 0.85,
      })
      if (!active.current) return
      const name = fileName.replace(/\.(glb|vrm)$/i, vrm ? '.optimized.vrm' : '.optimized.glb')
      download(name, new Blob([output], { type: 'model/gltf-binary' }))
      const changeBytes = afterBytes - beforeBytes
      const sizeChange = changeBytes === 0 ? 'ファイルサイズは同じ' :
        formatBytes(Math.abs(changeBytes)) + (changeBytes > 0 ? ' 増加' : ' 削減')
      setResult(`${name}　${formatBytes(beforeBytes)} → ${formatBytes(afterBytes)}（${sizeChange}）`)
      toast('ダウンロードを開始しました')
    } catch (cause) {
      if (!active.current) return
      const message = errorMessage(cause, '画像を変換できませんでした')
      setError(message)
      fail(message)
    } finally {
      if (active.current) setBusy(false)
    }
  }
  return <section className="lab-diagnostics stack min-w-0 text-sm wrap-anywhere" aria-label="テクスチャ最適化">
    <h3>テクスチャ最適化</h3>
    <label className="field">目標プラットフォーム
      <select className="min-h-11" disabled={busy} value={options.target}
        onChange={e => change(preset(e.target.value as OptimizeTargetId))}>
        {Object.entries(OPTIMIZE_TARGETS).map(([id, target]) => <option key={id} value={id}>{target.label}</option>)}
      </select>
    </label>
    <div className="row flex-wrap">
      <label className="field grow">長辺の上限
        <select className="min-h-11" disabled={busy} value={options.maxTextureSize}
          onChange={e => change({ ...options, maxTextureSize: Number(e.target.value) as OptimizeOptions['maxTextureSize'] })}>
          {[512, 1024, 2048].map(size => <option key={size} value={size}>{size} px</option>)}
        </select>
      </label>
      <label className="field grow">圧縮形式
        <select className="min-h-11" disabled={busy} value={options.format}
          onChange={e => change({ ...options, format: e.target.value as OptimizeOptions['format'] })}>
          {Object.entries(textureFormats).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
    </div>
    <div className="stack">
      {!sim.textures.length ? <p>VRAM を推定できるテクスチャがありません。</p> : <>
        <div className="spread flex-wrap gap-2">
          <strong>VRAM 推定</strong>
          {complete ? <StatusIndicator tone={within ? 'ok' : 'warn'}>
            目安 {formatBytes(sim.budgetBytes)} {within ? '以内' : '超過'}
          </StatusIndicator> : <span>寸法が分かる画像のみ集計</span>}
        </div>
        <dl className="lab-stats num">
          <div><dt>現在（RGBA8）</dt><dd>{formatBytes(sim.beforeBytes)}</dd></div>
          <div><dt>最適化後</dt><dd>{formatBytes(sim.afterBytes)}</dd></div>
          <div><dt>{sim.savedBytes < 0 ? '増加' : '削減'}</dt>
            <dd>{formatBytes(Math.abs(sim.savedBytes))}（{Math.abs(sim.reductionPercent).toFixed(1)}%）</dd></div>
          <div><dt>縮小対象</dt><dd>{sim.resizedCount} / {sim.textures.length} 枚</dd></div>
        </dl>
      </>}
    </div>
    {!!sim.actions.length && <ul className="list-disc ps-5">{sim.actions.map(action => <li key={action}>{action}</li>)}</ul>}
    <p className="text-muted-foreground">長辺の上限を超える埋め込み画像を縮小し、{png ? 'PNG' : 'WebP（品質 85%）'} で保存します。出力ファイルの容量が増える場合があります。GPU 圧縮は適用されません。</p>
    <button type="button" className="primary min-h-11" disabled={busy || disabled} onClick={save}>
      <Download aria-hidden />{busy ? '変換中…' : '軽量化 GLB を書き出す'}
    </button>
    <div role="status" className="num">{busy ? '画像を変換しています' : result}</div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <details>
      <summary className="min-h-11">glTF Transform CLI</summary>
      <div className="stack">
        <p>ファイルのある場所で実行してください（Bash）。</p>
        {vrm && <p className="text-warning">CLI では VRM 拡張が失われる場合があります。出力は GLB です。</p>}
        {options.format !== 'webp' && options.format !== 'rgba8' &&
          <p>KTX2 変換には KTX-Software（toktx）が必要です。GPU 上の形式は実行環境で決まります。</p>}
        <pre className="whitespace-pre-wrap wrap-anywhere select-text" tabIndex={0}><code>{command}</code></pre>
        <button type="button" className="min-h-11" onClick={() => void copyCode(command)}><Copy aria-hidden />コマンドをコピー</button>
      </div>
    </details>
  </section>
}
