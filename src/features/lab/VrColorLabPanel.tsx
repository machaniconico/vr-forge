import { useEffect, useId, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, FilePickButton, toast } from '@/components/ui/common'
import {
  createDisplayTransform, evaluateVrColor, sampleToneCurve, VR_COLOR_PRESETS, VR_DISPLAYS,
  type DisplayTech, type ToneMapper, type VrColorInput,
} from '@/core/vrColorEval'
import { exportTextFile } from '@/lib/tauriBridge'

const mappers = { none: 'None（クランプ）', reinhard: 'Reinhard', 'aces-filmic': 'ACES Filmic', agx: 'AgX' }
const ranges = [
  ['exposureEv', '露出補正', -3, 3, 0.1, ' EV'],
  ['blackLift8bit', '暗部リフト', 0, 16, 1, ' / 255'],
  ['gamma', '出力ガンマ', 1.8, 2.6, 0.1, ''],
  ['sceneDynamicRangeEv', 'シーン DR', 6, 16, 1, ' EV'],
] as const
const statuses = {
  optimal: ['適正', 'ok'], caution: ['注意', 'warn'], risk: ['要対策', 'error'],
  low: ['低', 'ok'], medium: ['中', 'warn'], high: ['高', 'error'],
} as const

function Verdict({ value }: { value: keyof typeof statuses }) {
  const [label, tone] = statuses[value]
  return <StatusIndicator tone={tone}>{label}</StatusIndicator>
}

export const linear = Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2)

// Keep the chart in scene-linear space until both previews have been rendered.
function chart(ctx: CanvasRenderingContext2D, range: number, encode: (v: number) => number) {
  const { width, height } = ctx.canvas
  const pixels = ctx.createImageData(width, height)
  const bands = [[1, 1, 1], [1, 0.16, 0.04], [0.04, 0.8, 1]]
  for (let x = 0; x < width; x++) {
    const u = x / (width - 1)
    const shadow = (Math.floor(x * 16 / width) * 2 / 255) ** 2.2
    const light = 0.18 * 2 ** ((u - 0.5) * range)
    const rows = [[shadow, shadow, shadow], ...bands.map(rgb => rgb.map(c => c * light))]
    rows.forEach((row, band) => {
      const rgba = [...row.map(v => 255 * encode(v)), 255]
      for (let y = band * height / 4; y < (band + 1) * height / 4; y++) {
        pixels.data.set(rgba, (y * width + x) * 4)
      }
    })
  }
  ctx.putImageData(pixels, 0, 0)
}

function Preview({ input, image }: { input: VrColorInput; image?: HTMLImageElement }) {
  const before = useRef<HTMLCanvasElement>(null)
  const after = useRef<HTMLCanvasElement>(null)
  const scale = image ? Math.min(1, 640 / Math.max(image.naturalWidth, image.naturalHeight)) : 1
  const width = image ? Math.max(1, Math.round(image.naturalWidth * scale)) : 512
  const height = image ? Math.max(1, Math.round(image.naturalHeight * scale)) : 256

  useEffect(() => {
    const source = before.current?.getContext('2d', { willReadFrequently: true })
    const target = after.current?.getContext('2d')
    if (!source || !target) return
    const transform = createDisplayTransform(input)
    if (!image) {
      chart(source, input.sceneDynamicRangeEv, v => Math.min(1, v) ** (1 / 2.2))
      chart(target, input.sceneDynamicRangeEv, transform)
      return
    }
    source.clearRect(0, 0, width, height)
    source.drawImage(image, 0, 0, width, height)
    const pixels = source.getImageData(0, 0, width, height)
    const lut = linear.map(v => 255 * transform(v))
    for (let i = 0; i < pixels.data.length; i += 4) {
      for (let c = i; c < i + 3; c++) pixels.data[c] = lut[pixels.data[c]]
    }
    target.putImageData(pixels, 0, 0)
  }, [input, image, width, height])

  return <div>
    <div className="grid grid-cols-2 gap-3">
      {([['変換前', before], ['変換後', after]] as const).map(([label, ref]) =>
        <figure key={label} className="min-w-0">
          <figcaption className="mb-2">{label}</figcaption>
          <canvas ref={ref} width={width} height={height} role="img" aria-label={label + 'のプレビュー'}
            className="block w-full aspect-video object-contain rounded-sm bg-surface-0 border border-border" />
        </figure>)}
    </div>
    <p className="text-muted-foreground text-sm mt-2">{image ? '入力はガンマ 2.2 として処理します。シーン DR は判定とグラフに反映します。'
      : digits('上段は暗部 0〜30 / 255（2 刻み）。下の 3 段は白・暖色・寒色の HDR 階調です。')}</p>
  </div>
}

function ToneCurve({ input }: { input: VrColorInput }) {
  const points = sampleToneCurve(input).map(({ x, y }) => `${40 + x * 400},${136 - y * 120}`).join(' ')
  return <div>
    <h3>トーンカーブ</h3>
    <svg className="w-full max-w-xl mx-auto num" viewBox="0 0 480 178" role="img"
      aria-label={`${mappers[input.toneMapper]} のトーンカーブ。横軸は中間灰からの相対露出 EV、縦軸は出力値`}>
      {[0, 0.5, 1].map(v => <g key={v} className="fill-muted-foreground text-sm">
        <path d={`M40 ${136 - v * 120}h400 M${40 + v * 400} 16v120`} className="stroke-border-strong" strokeDasharray="3 4" />
        <text x="32" y={141 - v * 120} textAnchor="end">{v}</text>
        <text x={40 + v * 400} y="160" textAnchor="middle">{(v - 0.5) * input.sceneDynamicRangeEv} EV</text>
      </g>)}
      <polyline points={points} className="stroke-accent" strokeWidth="2.5" fill="none" />
    </svg>
    <p className="text-muted-foreground text-sm">{digits('横軸は 18% グレーを 0 EV とした露出、縦軸は黒レベルを含む出力です。')}</p>
  </div>
}

export function VrColorLabPanel() {
  const [input, setInput] = useState<VrColorInput>(VR_COLOR_PRESETS[0].input)
  const [file, setFile] = useState<File>()
  const [image, setImage] = useState<HTMLImageElement>()
  const [error, setError] = useState('')
  const feedback = useId()
  const picker = useRef<HTMLButtonElement>(null)
  const preset = VR_COLOR_PRESETS.find(p => p.input === input)
  const result = evaluateVrColor(input)
  const display = VR_DISPLAYS[input.displayTech]
  const report = JSON.stringify({ input, result }, null, 2)

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => setImage(img)
    img.onerror = () => setError('画像を読み込めません。別の PNG / WebP を選んでください。')
    img.src = url
    return () => {
      img.onload = img.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [file])

  function choose(next?: File) {
    const invalid = next && !(next.type ? /^image\/(png|webp)$/.test(next.type) : /\.(png|webp)$/i.test(next.name))
    setImage(undefined)
    setError(invalid ? 'PNG または WebP を選んでください。' : '')
    setFile(invalid ? undefined : next)
  }

  async function save() {
    try {
      if (await exportTextFile('vr-color-lab.json', report)) toast('評価結果を保存しました')
    } catch (e) { fail(e) }
  }

  return <div className="split">
    <section className="panel scroll pad" aria-label="VR カラー設定">
      <div className="stack">
        <h2>表示条件</h2>
        <label className="field">プリセット
          <select value={preset?.id ?? ''} onChange={e => {
            const next = VR_COLOR_PRESETS.find(p => p.id === e.target.value)
            if (next) setInput(next.input)
          }}>
            <option value="" disabled>カスタム</option>
            {VR_COLOR_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">ディスプレイ方式
          <select value={input.displayTech} onChange={e => setInput({ ...input, displayTech: e.target.value as DisplayTech })}>
            {Object.entries(VR_DISPLAYS).map(([id, d]) => <option key={id} value={id}>{d.name} · {d.peak} nits</option>)}
          </select>
        </label>
        <label className="field">トーンマッパー
          <select value={input.toneMapper} onChange={e => setInput({ ...input, toneMapper: e.target.value as ToneMapper })}>
            {Object.entries(mappers).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        {ranges.map(([key, label, min, max, step, unit]) =>
          <label key={key} className="field">
            <span className="spread">{label}<span className="num">{input[key].toFixed(step === 1 ? 0 : 1)}{unit}</span></span>
            <input type="range" min={min} max={max} step={step} value={input[key]} aria-label={label}
              className="w-full h-6" onChange={e => setInput({ ...input, [key]: e.target.valueAsNumber })} />
          </label>)}
        <FilePickButton label="テスト画像（PNG / WebP）" accept="image/png,image/webp,.png,.webp"
          fileName={file?.name} onFileChange={choose} buttonRef={picker} aria-invalid={!!error} aria-describedby={feedback} />
        <div id={feedback}>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          {!image && <p role="status">{file && !error ? '読み込み中…' : '内蔵テストチャートを表示中'}</p>}
        </div>
        {(file || error) && <button type="button" onClick={() => { choose(); picker.current?.focus() }}>内蔵チャートに戻す</button>}
      </div>
    </section>
    <section className="panel scroll pad" tabIndex={0} aria-label="VR カラー評価">
      <div className="stack">
        <div className="spread flex-wrap" role="status">
          <h2>{display.name} の総合判定</h2><Verdict value={result.status} />
        </div>
        <table aria-label="ディスプレイ特性とリスク"><tbody>
          <tr><th scope="row">コントラスト比</th><td className="num">{Math.round(result.contrastRatio).toLocaleString('ja-JP')}:1</td></tr>
          <tr><th scope="row">黒レベル</th><td className="num">{result.blackLevelNits} nits</td></tr>
          <tr><th scope="row">Black Smear</th><td><Verdict value={result.blackSmearRisk} /></td></tr>
          <tr><th scope="row">ハイライト白飛び</th><td><Verdict value={result.highlightClippingRisk} /></td></tr>
        </tbody></table>
        <Preview input={input} image={image} />
        <ToneCurve input={input} />
        <h3>最適化ヒント</h3>
        <p>{digits(`推奨暗部リフト　${result.recommendedBlackLift8bit} / 255`)}</p>
        <ul className="list-disc pl-5 space-y-2">{result.advice.map(item => <li key={item}>{digits(item)}</li>)}</ul>
        <p className="text-muted-foreground text-sm">判定は設定値に基づく目安です。プレビューは SDR での近似で、残像や Mura は再現しません。</p>
        <div className="row flex-wrap">
          <button type="button" onClick={() => void copyCode(report)}><Copy aria-hidden />評価をコピー</button>
          <button type="button" onClick={() => void save()}><Download aria-hidden />JSON を保存</button>
        </div>
      </div>
    </section>
  </div>
}
