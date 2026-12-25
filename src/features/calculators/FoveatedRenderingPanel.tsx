import { useId, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { engines } from '@/core/actionMap'
import {
  evaluateFoveation, foveationLimits, generateFoveationCode, normalizeFoveationInput,
  FOVEATION_PRESETS, OUTER_RATES, TARGET_HZ, TRACKER_HZ, type FoveationEngine, type FoveationInput,
} from '@/core/foveatedRendering'
import { exportTextFile } from '@/lib/tauriBridge'

const statuses = { optimal: ['最適', 'ok'], caution: ['注意', 'warn'], risk: ['要調整', 'error'] } as const
const risks = { low: '低', medium: '中', high: '高' }
const engineNames = { unity: engines.unity, unreal: engines.unreal, godot: engines.godot, openxr: 'OpenXR C++' }
const rateLabel = (rate: string) => rate.replace('x', '×')

function FieldOfView({ input }: { input: FoveationInput }) {
  const clipId = useId()
  const tracked = input.mode === 'etfr'
  const x = tracked ? input.gazeOffsetXDeg : 0
  const y = tracked ? input.gazeOffsetYDeg : 0
  const scale = 200 / input.fovDeg
  const rings = [
    ['中心窩 1×1', input.innerRadiusDeg, 'fill-accent'],
    ['中間 2×2', input.middleRadiusDeg, 'fill-muted-foreground'],
    ['周辺 ' + rateLabel(input.outerRate), null, 'fill-surface-3'],
  ] as const
  const center = tracked ? `視線位置 X ${x}° / Y ${y}°` : '視野中央に固定'
  return <figure className="chart-section">
    <figcaption className="spread flex-wrap">片眼のシェーディング分布<span className="num">FOV {input.fovDeg}°</span></figcaption>
    <div className="row flex-wrap justify-center rounded bg-surface-0 p-2">
      <svg viewBox="-120 -120 240 240" className="w-full max-w-60" role="img"
        aria-label={`片眼 FOV ${input.fovDeg}°、${center}。中心窩 1×1 半径 ${input.innerRadiusDeg}°、中間 2×2 半径 ${input.middleRadiusDeg}°、周辺 ${rateLabel(input.outerRate)}。`}>
        <defs><clipPath id={clipId}><circle r="100" /></clipPath></defs>
        <circle r="100" className={rings[2][2]} />
        <path d="M-112 0H112 M0 -112V112" className="stroke-border-strong" strokeDasharray="3 4" />
        <g clipPath={`url(#${clipId})`}>
          <g transform={`translate(${x * scale} ${-y * scale})`} className="stroke-surface-0" strokeWidth="1.5">
            <circle r={input.middleRadiusDeg * scale} className={rings[1][2]} />
            <circle r={input.innerRadiusDeg * scale} className={rings[0][2]} />
            <path d="M-6 0H6 M0 -6V6" strokeWidth="2" />
          </g>
        </g>
        <circle r="100" className="stroke-border-strong" fill="none" />
      </svg>
      <ul className="stack p-2">
        {rings.map(([label, radius, color]) => <li className="row" key={label}>
          <svg className="size-3" viewBox="0 0 12 12" aria-hidden="true">
            <circle r="5" cx="6" cy="6" className={color + ' stroke-border-strong'} />
          </svg>
          <span className="num">{label}</span>
          <span className="num text-muted-foreground">{radius === null ? '視野端まで' : `半径 ${radius}°`}</span>
        </li>)}
        <li className="num text-sm">{center}</li>
      </ul>
    </div>
  </figure>
}

function CodePreview({ input }: { input: FoveationInput }) {
  const [engine, setEngine] = useState<FoveationEngine>('unity')
  const [busy, setBusy] = useState<'copy' | 'save' | ''>('')
  const file = generateFoveationCode(engine, input)
  async function exportCode(action: 'copy' | 'save') {
    setBusy(action)
    try {
      if (action === 'copy') await copyCode(file.content)
      else if (await exportTextFile(file.filename, file.content)) toast('設定コードを保存しました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }
  return <section className="stack border-t pt-4">
    <h3>エンジン設定コード</h3>
    <p className="text-sm text-muted-foreground">周辺レートを強度に換算した設定例です。実際の半径や視線追跡の対応状況は機器とランタイムに依存します。</p>
    <div className="spread flex-wrap items-end">
      <label className="field">エンジン
        <select value={engine} onChange={e => setEngine(e.target.value as FoveationEngine)}>
          {Object.entries(engineNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <div className="actions">
        <button disabled={!!busy} onClick={() => void exportCode('copy')}><Copy size={16} aria-hidden="true" />{busy === 'copy' ? 'コピー中' : 'コピー'}</button>
        <button disabled={!!busy} onClick={() => void exportCode('save')}><Download size={16} aria-hidden="true" />{busy === 'save' ? '保存中' : '保存'}</button>
      </div>
    </div>
    <div className="stack !gap-1">
      <span className="num text-sm text-muted-foreground">{file.filename}</span>
      <pre className="code-highlight max-h-64" tabIndex={0} aria-label={file.filename}><code>{file.content}</code></pre>
    </div>
  </section>
}

export function FoveatedRenderingPanel() {
  const [input, setInput] = useState<FoveationInput>(FOVEATION_PRESETS[0])
  const result = evaluateFoveation(input)
  const [status, tone] = statuses[result.status]
  const tracked = input.mode === 'etfr'
  const limits = foveationLimits(input.fovDeg, input.innerRadiusDeg)
  const rangeKeys = Object.keys(limits) as (keyof typeof limits)[]
  const preset = FOVEATION_PRESETS.find(p => p.mode === input.mode && p.outerRate === input.outerRate &&
    p.targetHz === input.targetHz && p.eyeTrackerHz === input.eyeTrackerHz &&
    rangeKeys.every(key => p[key] === input[key]))

  function update(patch: Partial<FoveationInput>) {
    setInput(current => normalizeFoveationInput({ ...current, ...patch }))
  }

  function range(key: keyof typeof limits, label: string, unit = '°', step = 1) {
    const [min, max] = limits[key]
    const text = input[key].toFixed(step < 1 ? 1 : 0) + unit
    return <label className="field">
      <span className="spread">{label}<span className="num">{text}</span></span>
      <input type="range" className="w-full h-8" min={min} max={max} step={step} value={input[key]}
        aria-label={label} aria-valuetext={text} onChange={e => update({ [key]: e.target.valueAsNumber })} />
    </label>
  }

  return <div className="split">
    <section className="panel scroll pad">
      <div className="stack">
        <h2>フォービエーション設定</h2>
        <label className="field">プリセット
          <select value={preset?.id ?? ''} onChange={e => setInput(FOVEATION_PRESETS.find(p => p.id === e.target.value) ?? FOVEATION_PRESETS[0])}>
            <option value="" disabled>カスタム</option>
            {FOVEATION_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">方式
          <select value={input.mode} onChange={e => update({ mode: e.target.value as FoveationInput['mode'] })}>
            <option value="ffr">固定 FFR</option>
            <option value="etfr">視線追跡 ETFR</option>
          </select>
        </label>
        {range('fovDeg', '片眼の水平 FOV')}
        {range('innerRadiusDeg', '中心窩半径', '°', 0.5)}
        {range('middleRadiusDeg', '中間半径', '°', 0.5)}
        <label className="field">周辺シェーディングレート
          <select className="num" value={input.outerRate} onChange={e => update({ outerRate: OUTER_RATES[e.target.selectedIndex] })}>
            {OUTER_RATES.map(rate => <option key={rate} value={rate}>{rateLabel(rate)}</option>)}
          </select>
        </label>
        {range('baseGpuMs', '基準 GPU 時間', ' ms', 0.1)}
        <label className="field">目標リフレッシュレート
          <select className="num" value={input.targetHz} onChange={e => update({ targetHz: TARGET_HZ[e.target.selectedIndex] })}>
            {TARGET_HZ.map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
          </select>
        </label>
        {tracked && <>
          <label className="field">アイトラッキング周波数
            <select className="num" value={input.eyeTrackerHz} onChange={e => update({ eyeTrackerHz: TRACKER_HZ[e.target.selectedIndex] })}>
              {TRACKER_HZ.map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
            </select>
          </label>
          {range('eyeToPhotonMs', 'Eye-to-Photon 遅延', ' ms')}
          <h3>視線オフセット（プレビュー用）</h3>
          {range('gazeOffsetXDeg', '水平 X')}
          {range('gazeOffsetYDeg', '垂直 Y')}
        </>}
      </div>
    </section>
    <section className="panel scroll pad min-w-0" aria-label="フォービエーション評価" tabIndex={0}>
      <div className="stack">
        <div role="status" aria-atomic="true">
          <div className="spread flex-wrap"><h2>総合判定</h2><StatusIndicator tone={tone}>{status}</StatusIndicator></div>
          <div className="flex flex-wrap items-baseline gap-x-3">
            シェーディング削減率
            <span className="num"><span className="value">{result.pixelShaderReductionPct.toFixed(1)}</span> %</span>
          </div>
        </div>
        <table><tbody>
          <tr><th scope="row">推定 GPU 時間</th><td className="num text-right">{result.estimatedGpuMs.toFixed(2)} ms（{result.savedGpuMs.toFixed(2)} ms 短縮）</td></tr>
          <tr><th scope="row">フレーム予算 / 残り</th><td className="num text-right">{result.frameBudgetMs.toFixed(2)} ms / {result.effectiveRefreshHeadroomMs.toFixed(2)} ms</td></tr>
          {tracked && <tr><th scope="row">サッカード追従リスク</th><td className="num text-right">{risks[result.saccadeLagRisk]}（300°/s で {result.lagDeg.toFixed(1)}° のずれ）</td></tr>}
        </tbody></table>
        <p className="text-sm text-muted-foreground">正面視の円形視野で、GPU 時間がシェーディング量に比例すると仮定した概算です。</p>
        <FieldOfView input={input} />
        <h3>最適化のヒント</h3>
        {result.advice.map(tip => <p key={tip}>{digits(tip)}</p>)}
        <CodePreview input={input} />
      </div>
    </section>
  </div>
}
