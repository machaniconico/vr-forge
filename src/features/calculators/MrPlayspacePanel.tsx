import { useId, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { engines, type Engine } from '@/core/actionMap'
import {
  evaluateMrDesign, generateMrSetupCode, MR_LIMITS, MR_PRESETS, MR_REFRESH_RATES,
  type MrDesignInput, type MrDesignResult,
} from '@/core/mrDesign'
import { exportTextFile } from '@/lib/tauriBridge'

const defaults = MR_PRESETS[0]
const ranges = [
  ['roomWidthM', '部屋幅', 'm', 0.1],
  ['roomDepthM', '部屋奥行', 'm', 0.1],
  ['furnitureCoveragePct', '家具占有率', '%', 1],
  ['userHeightCm', '身長', 'cm', 1],
  ['roomLux', '室内照度', 'lux', 10],
  ['uiLuminanceNits', 'MR UI 輝度', 'cd/m²', 1],
] as const

const playModes = { stationary: '定位置', roomscale: 'Roomscale', 'mr-freeroam': 'MR Free-Roam' }
const passthroughModes = { off: 'オフ', 'color-passthrough': 'カラー', 'passthrough-depth': 'カラー＋環境深度' }
const statuses = { safe: ['安全', 'ok'], caution: ['注意', 'warn'], unsafe: ['危険', 'error'] } as const

function PlayspaceDiagram({ input, result }: { input: MrDesignInput; result: MrDesignResult }) {
  const { roomWidthM, roomDepthM, furnitureCoveragePct } = input
  const { safeInnerWidthM, safeInnerDepthM, armReachM } = result
  const scale = Math.min(300 / roomWidthM, 176 / roomDepthM, 88 / armReachM)
  const cx = 178, cy = 128
  const width = roomWidthM * scale, depth = roomDepthM * scale
  const left = cx - width / 2, top = cy - depth / 2, right = cx + width / 2
  const reachRadius = armReachM * scale
  const clearScale = Math.sqrt(1 - furnitureCoveragePct / 100)
  const clearWidth = width * clearScale, clearDepth = depth * clearScale
  const safeWidth = safeInnerWidthM * scale, safeDepth = safeInnerDepthM * scale
  const hasInnerArea = safeWidth > 0 && safeDepth > 0

  return <figure className="chart-section">
    <figcaption>プレイエリアの俯瞰図</figcaption>
    <svg viewBox="0 0 416 224" role="img" className="mx-auto block w-full max-w-md rounded bg-surface-0 num"
      aria-label={`部屋は幅 ${roomWidthM.toFixed(1)} m、奥行 ${roomDepthM.toFixed(1)} m。家具占有率 ${furnitureCoveragePct} %。安全領域は ${safeInnerWidthM.toFixed(2)} × ${safeInnerDepthM.toFixed(2)} m、腕リーチ半径は ${armReachM.toFixed(2)} m。`}>
      <rect x={left} y={top} width={width} height={depth} className="mr-furniture" />
      <rect x={cx - clearWidth / 2} y={cy - clearDepth / 2} width={clearWidth} height={clearDepth}
        className="fill-surface-0" />
      <rect x={left} y={top} width={width} height={depth} fill="none" className="stroke-border-strong"
        vectorEffect="non-scaling-stroke" />
      {hasInnerArea && <rect x={cx - safeWidth / 2} y={cy - safeDepth / 2} width={safeWidth} height={safeDepth}
        className="fov-right fill-none!" vectorEffect="non-scaling-stroke" />}
      <circle cx={cx} cy={cy} r={reachRadius} fill="none" className="stroke-foreground"
        vectorEffect="non-scaling-stroke" />
      <text x={cx} y={Math.min(top, cy - reachRadius) - 8} textAnchor="middle" className="fill-muted-foreground" fontSize="20">{roomWidthM.toFixed(1)} m</text>
      <text x={Math.max(right, cx + reachRadius) + 9} y={cy + 5} className="fill-muted-foreground" fontSize="20">{roomDepthM.toFixed(1)} m</text>
    </svg>
    <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm">
      <li className="row"><svg className="size-3 shrink-0" viewBox="0 0 12 12" aria-hidden="true">
        <rect x=".5" y=".5" width="11" height="11" className="mr-furniture stroke-border-strong" />
      </svg>家具エリア目安</li>
      <li className="row"><span className="inline-block w-4 border-t-2 border-dashed border-accent" aria-hidden="true" />
        {hasInnerArea ? 'Guardian 安全境界（推定）' : 'Guardian 安全領域なし'}</li>
      <li className="row"><span className="inline-block size-3 rounded-full border border-foreground" aria-hidden="true" />
        腕リーチ半径 <span className="num">{armReachM.toFixed(2)} m</span></li>
    </ul>
    <p className="mt-2 text-sm text-muted-foreground">図では家具を壁沿いに配置しています。総合判定は設計上の目安です。使用前に実際の障害物と機器の境界を確認してください。</p>
  </figure>
}

function MrSetupPreview({ input }: { input: MrDesignInput }) {
  const [engine, setEngine] = useState<Engine>('unity')
  const [busy, setBusy] = useState<'copy' | 'save' | ''>('')
  const file = generateMrSetupCode(engine, input)

  async function exportCode(action: 'copy' | 'save') {
    setBusy(action)
    try {
      if (action === 'copy') {
        await copyCode(file.content)
      } else if (await exportTextFile(file.filename, file.content)) {
        toast('セットアップコードを保存しました')
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>MR セットアップコード</h3>
    <div className="spread flex-wrap items-end">
      <label className="field">エンジン
        <select value={engine} onChange={e => setEngine(e.target.value as Engine)}>
          {Object.entries(engines).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <div className="actions">
        <button disabled={!!busy} onClick={() => void exportCode('copy')}><Copy size={16} aria-hidden="true" />{busy === 'copy' ? 'コピー中' : 'コピー'}</button>
        <button disabled={!!busy} onClick={() => void exportCode('save')}><Download size={16} aria-hidden="true" />{busy === 'save' ? '保存中' : '保存'}</button>
      </div>
    </div>
    <div className="row flex-wrap">
      <span>必要な権限</span>
      {file.permissions.length ? file.permissions.map(permission => <code key={permission}
        className="level-badge max-w-full !whitespace-normal break-all">{permission}</code>) : <span>追加権限なし</span>}
    </div>
    <div className="stack !gap-1">
      <span className="num break-all text-sm text-muted-foreground">{file.filename}</span>
      <pre className="code-highlight max-h-48" tabIndex={0} aria-label={file.filename}><code>{file.content}</code></pre>
    </div>
  </section>
}

export function MrPlayspacePanel() {
  const headingId = useId()
  const [input, setInput] = useState<MrDesignInput>(defaults)
  const preset = MR_PRESETS.find(p =>
    ranges.every(([key]) => p[key] === input[key]) && p.playMode === input.playMode &&
    p.passthroughMode === input.passthroughMode && p.targetHz === input.targetHz)
  const result = evaluateMrDesign(input)
  const [status, tone] = statuses[result.status]

  function update(patch: Partial<MrDesignInput>) {
    setInput(current => ({ ...current, ...patch }))
  }

  return <div className="split">
    <section className="panel scroll pad">
      <div className="stack">
        <h2>部屋と表示の設定</h2>
        <label className="field">プリセット
          <select value={preset?.id ?? ''} onChange={e => setInput(MR_PRESETS.find(p => p.id === e.target.value) ?? defaults)}>
            <option value="" disabled>カスタム</option>
            {MR_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {ranges.map(([key, label, unit, step]) => {
          const [min, max] = MR_LIMITS[key]
          const value = input[key]
          const text = `${step < 1 ? value.toFixed(1) : value} ${unit}`
          return <label className="field" key={key}>
            <span className="spread flex-wrap">{label}<span className="num">{text}</span></span>
            <input type="range" className="w-full h-8" min={min} max={max} step={step} value={value}
              aria-label={label} aria-valuetext={text} onChange={e => update({ [key]: e.target.valueAsNumber })} />
          </label>
        })}
        <label className="field">プレイモード
          <select value={input.playMode} onChange={e => update({ playMode: e.target.value as MrDesignInput['playMode'] })}>
            {Object.entries(playModes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="field">パススルーモード
          <select value={input.passthroughMode} onChange={e => update({ passthroughMode: e.target.value as MrDesignInput['passthroughMode'] })}>
            {Object.entries(passthroughModes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="field">目標リフレッシュレート
          <select className="num" value={input.targetHz} onChange={e => update({ targetHz: MR_REFRESH_RATES[e.target.selectedIndex] })}>
            {MR_REFRESH_RATES.map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
          </select>
        </label>
      </div>
    </section>
    <section className="panel scroll pad min-w-0" aria-labelledby={headingId} tabIndex={0}>
      <div className="stack">
        <div className="spread flex-wrap">
          <h2 id={headingId}>総合判定</h2>
          <div role="status"><StatusIndicator tone={tone}>{status}</StatusIndicator></div>
        </div>
        <table><tbody>
          <tr><th scope="row">有効面積（家具を除く）</th><td className="num text-right">{result.usableAreaM2.toFixed(2)} m²</td></tr>
          <tr><th scope="row">Guardian 推奨マージン（片側）</th><td className="num text-right">{result.recommendedGuardianMarginM.toFixed(2)} m</td></tr>
          <tr><th scope="row">推定安全領域（幅 × 奥行）</th><td className="num text-right">{result.safeInnerWidthM.toFixed(2)} × {result.safeInnerDepthM.toFixed(2)} m</td></tr>
          <tr><th scope="row">残りアプリ GPU 予算</th><td className="num text-right">{result.remainingAppBudgetMs.toFixed(2)} ms</td></tr>
          <tr><th scope="row">MR UI コントラスト比（推定）</th><td className="num text-right">{result.uiContrastRatio.toFixed(2)} : 1</td></tr>
        </tbody></table>
        <PlayspaceDiagram input={input} result={result} />
        <MrSetupPreview input={input} />
        <section className="stack border-t pt-4">
          <h3>安全・最適化のヒント</h3>
          <ul className="list-disc space-y-2 pl-5">
            {result.advice.map(tip => <li key={tip}>{digits(tip)}</li>)}
          </ul>
        </section>
      </div>
    </section>
  </div>
}
