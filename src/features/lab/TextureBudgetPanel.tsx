import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Copy, Download, Plus, Trash2 } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, FilePickButton, toast } from '@/components/ui/common'
import { formatBytes } from '@/core/display'
import {
  compareFormats, evaluateTextureBudget, generateTexturePipelineScript,
  TEXTURE_FORMATS, TEXTURE_PRESETS, VRAM_TARGETS,
  type TextureFormatId, type TexturePipelineTool, type TextureSlot, type VramTargetId,
} from '@/core/textureBudget'
import { exportTextFile } from '@/lib/tauriBridge'
import { colors } from './sceneColors'

const sizes = [256, 512, 1024, 2048, 4096]
const usages = { albedo: 'Albedo', normal: 'Normal', orm: 'ORM', lightmap: 'Lightmap', ui: 'UI' } as const
const formats = Object.entries(TEXTURE_FORMATS)
const tools: TexturePipelineTool[] = ['toktx', 'astcenc', 'basisu', 'unity-importer']
const statuses = {
  optimal: { label: '適正', tone: 'ok', fill: 'fill-success' },
  caution: { label: '注意', tone: 'warn', fill: 'fill-warning' },
  over: { label: '予算超過', tone: 'error', fill: 'fill-destructive' },
} as const
const number = (value: number, maximumFractionDigits = 1) => value.toLocaleString('ja-JP', { maximumFractionDigits })
const slotName = (slot: TextureSlot, index: number) => slot.name.trim() || `スロット ${index + 1}`
const presetDefaults = TEXTURE_PRESETS[0]

const sampleSize = 512
const srgbToLinear = Array.from({ length: 256 }, (_, byte) => {
  const value = byte / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
})
const linearToSrgb = (value: number) =>
  value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055

function drawTestPattern(ctx: CanvasRenderingContext2D) {
  const size = sampleSize
  const gradient = ctx.createLinearGradient(0, 0, size, size)
  gradient.addColorStop(0, colors.space)
  gradient.addColorStop(0.5, colors.left)
  gradient.addColorStop(1, colors.violet)
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, size, size)

  ctx.save()
  ctx.translate(size * 0.76, size * 0.4)
  for (let i = 0; i < 72; i++) {
    ctx.rotate(Math.PI / 36)
    ctx.fillStyle = i % 2 ? colors.space : colors.white
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, 100, 0, Math.PI / 36)
    ctx.fill()
  }
  ctx.restore()

  for (const [index, cell] of [2, 4, 8, 16].entries()) {
    for (let y = 0; y < 64; y += cell) {
      for (let x = 0; x < 96; x += cell) {
        ctx.fillStyle = (x / cell + y / cell) % 2 ? colors.white : colors.space
        ctx.fillRect(22 + index * 124 + x, 403 + y, cell, cell)
      }
    }
  }

  ctx.fillStyle = colors.space
  ctx.font = 'bold 37px sans-serif'
  ctx.fillText('VR FORGE', 24, 71)
  ctx.font = '16px monospace'
  ctx.fillText('0123456789 / Aa Bb Cc', 24, 103)
  ctx.strokeStyle = colors.white
  for (let width = 1; width <= 5; width++) {
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(25, 115 + width * 32)
    ctx.lineTo(218, 215 + width * 32)
    ctx.stroke()
  }
}

function downsampleLinear(source: CanvasRenderingContext2D, target: CanvasRenderingContext2D) {
  const { width: sourceWidth, height: sourceHeight } = source.canvas
  const { width, height } = target.canvas
  if (width === sourceWidth && height === sourceHeight) {
    target.clearRect(0, 0, width, height)
    target.drawImage(source.canvas, 0, 0)
    return
  }
  const { data: input } = source.getImageData(0, 0, sourceWidth, sourceHeight)
  const output = target.createImageData(width, height)
  const stepX = sourceWidth / width
  const stepY = sourceHeight / height
  // Area filtering keeps checkerboards balanced at both integer and fractional scales.
  for (let y = 0; y < height; y++) {
    const top = y * stepY
    const bottom = Math.min((y + 1) * stepY, sourceHeight)
    for (let x = 0; x < width; x++) {
      const left = x * stepX
      const right = Math.min((x + 1) * stepX, sourceWidth)
      let opacity = 0
      let red = 0, green = 0, blue = 0
      for (let row = Math.floor(top); row < bottom; row++) {
        const overlapY = Math.min(row + 1, bottom) - Math.max(row, top)
        for (let col = Math.floor(left); col < right; col++) {
          const overlapX = Math.min(col + 1, right) - Math.max(col, left)
          const i = (row * sourceWidth + col) * 4
          const weight = overlapX * overlapY * input[i + 3]
          opacity += weight
          red += srgbToLinear[input[i]] * weight
          green += srgbToLinear[input[i + 1]] * weight
          blue += srgbToLinear[input[i + 2]] * weight
        }
      }
      if (!opacity) continue
      const i = (y * width + x) * 4
      output.data[i] = linearToSrgb(red / opacity) * 255
      output.data[i + 1] = linearToSrgb(green / opacity) * 255
      output.data[i + 2] = linearToSrgb(blue / opacity) * 255
      output.data[i + 3] = opacity / (stepX * stepY)
    }
  }
  target.putImageData(output, 0, 0)
}

function approximateBlocks(ctx: CanvasRenderingContext2D, format: TextureFormatId) {
  const { blockWidth, blockHeight, bpp } = TEXTURE_FORMATS[format]
  if (blockWidth === 1) return
  const { width, height } = ctx.canvas
  const pixels = ctx.getImageData(0, 0, width, height)
  const levels = bpp >= 8 ? 63 : bpp >= 4 ? 31 : 15
  const blend = bpp >= 8 ? 0.24 : bpp >= 4 ? 0.4 : 0.56
  for (let y = 0; y < height; y += blockHeight) {
    for (let x = 0; x < width; x += blockWidth) {
      const bottom = Math.min(y + blockHeight, height)
      const right = Math.min(x + blockWidth, width)
      const average = [0, 0, 0]
      let opacity = 0
      for (let row = y; row < bottom; row++) {
        for (let col = x; col < right; col++) {
          const i = (row * width + col) * 4
          const alpha = pixels.data[i + 3] / 255
          opacity += alpha
          for (let c = 0; c < 3; c++) average[c] += srgbToLinear[pixels.data[i + c]] * alpha
        }
      }
      if (!opacity) continue
      const blockMix = average.map(channel => channel / opacity * blend)
      for (let row = y; row < bottom; row++) {
        for (let col = x; col < right; col++) {
          const i = (row * width + col) * 4
          for (let c = 0; c < 3; c++) {
            const mixed = srgbToLinear[pixels.data[i + c]] * (1 - blend) + blockMix[c]
            pixels.data[i + c] = Math.round(linearToSrgb(mixed) * levels) * 255 / levels
          }
        }
      }
    }
  }
  ctx.putImageData(pixels, 0, 0)
}

function TexturePreview({ width, height, format }: Pick<TextureSlot, 'width' | 'height' | 'format'>) {
  const [file, setFile] = useState<File>()
  const [decoded, setDecoded] = useState<{ file: File; image: HTMLImageElement | null }>()
  const [fileError, setFileError] = useState('')
  const [scale, setScale] = useState(0.5)
  const before = useRef<HTMLCanvasElement>(null)
  const after = useRef<HTMLCanvasElement>(null)
  const fileButton = useRef<HTMLButtonElement>(null)
  const feedbackId = useId()

  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => setDecoded({ file, image })
    image.onerror = () => setDecoded({ file, image: null })
    image.src = url
    return () => {
      image.onload = image.onerror = null
      URL.revokeObjectURL(url)
    }
  }, [file])

  const current = decoded?.file === file ? decoded : undefined
  const image = current?.image
  const sourceWidth = image?.naturalWidth ?? sampleSize
  const sourceHeight = image?.naturalHeight ?? sampleSize
  const beforeScale = Math.min(1, sampleSize / Math.max(sourceWidth, sourceHeight))
  const afterScale = Math.min(beforeScale, width / sourceWidth, height / sourceHeight) * scale
  const beforeWidth = Math.max(1, Math.round(sourceWidth * beforeScale))
  const beforeHeight = Math.max(1, Math.round(sourceHeight * beforeScale))
  const afterWidth = Math.max(1, Math.round(sourceWidth * afterScale))
  const afterHeight = Math.max(1, Math.round(sourceHeight * afterScale))

  useEffect(() => {
    const original = before.current?.getContext('2d')
    const processed = after.current?.getContext('2d')
    if (!original || !processed) return
    original.clearRect(0, 0, beforeWidth, beforeHeight)
    if (image) original.drawImage(image, 0, 0, beforeWidth, beforeHeight)
    else drawTestPattern(original)
    downsampleLinear(original, processed)
    approximateBlocks(processed, format)
  }, [image, beforeWidth, beforeHeight, afterWidth, afterHeight, format])

  const error = fileError || (current?.image === null ? '画像を読み込めません。PNG または WebP を選び直してください。' : '')
  return <section className="stack border-t border-border pt-3">
    <h3>画質プレビュー</h3>
    <div className="flex flex-wrap items-center gap-4">
      <FilePickButton buttonRef={fileButton} label="PNG / WebP 画像" accept="image/png,image/webp,.png,.webp"
        fileName={file?.name} aria-describedby={feedbackId} aria-invalid={!!error} onFileChange={next => {
          const supported = next.type ? ['image/png', 'image/webp'].includes(next.type) : /\.(png|webp)$/i.test(next.name)
          setFile(supported ? next : undefined)
          setFileError(supported ? '' : 'PNG または WebP 画像を選んでください。')
        }} />
      <label className="field">プレビュー解像度
        <select value={scale} onChange={event => setScale(Number(event.target.value))}>
          <option value={1}>100%</option><option value={0.5}>50%</option><option value={0.25}>25%</option>
        </select>
      </label>
      {file && <button type="button" onClick={() => { setFile(undefined); setFileError(''); fileButton.current?.focus() }}>テストパターンに戻す</button>}
    </div>
    <div id={feedbackId}>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {!image && <p role="status" className="text-muted-foreground">
        {file && !current ? '画像を読み込み中…' : '内蔵テストパターン'}
      </p>}
    </div>
    <div className="grid grid-cols-2 gap-3">
      <figure className="min-w-0">
        <figcaption className="mb-2">{digits(`変換前 · ${sourceWidth} × ${sourceHeight}`)}</figcaption>
        <canvas ref={before} width={beforeWidth} height={beforeHeight} role="img" aria-label="元画像"
          className="block w-full aspect-square object-contain rounded-sm bg-surface-0 border border-border" />
      </figure>
      <figure className="min-w-0">
        <figcaption className="mb-2">{digits(`変換後 · ${afterWidth} × ${afterHeight}`)}</figcaption>
        <canvas ref={after} width={afterWidth} height={afterHeight} role="img" aria-label="縮小とブロック劣化を適用した画像"
          className="block w-full aspect-square object-contain rounded-sm bg-surface-0 border border-border" />
      </figure>
    </div>
    <p className="text-muted-foreground">
      {digits(`${TEXTURE_FORMATS[format].label} のブロックと解像度を Canvas で模擬しています。表示用の長辺は最大 512 px です。`)}
    </p>
  </section>
}

function PipelineOutput({ slots }: { slots: TextureSlot[] }) {
  const [tool, setTool] = useState<TexturePipelineTool>('toktx')
  const [saving, setSaving] = useState(false)
  const script = useMemo(() => generateTexturePipelineScript(tool, slots), [tool, slots])

  async function save() {
    setSaving(true)
    try {
      if (await exportTextFile(script.filename, script.content)) toast('スクリプトを保存しました')
    } catch (error) {
      fail(error)
    } finally {
      setSaving(false)
    }
  }

  return <section className="stack">
    <h3>圧縮・インポート設定</h3>
    <label className="field">出力ツール
      <select value={tool} onChange={event => setTool(event.target.value as TexturePipelineTool)}>
        {tools.map(id => <option key={id}>{id}</option>)}
      </select>
    </label>
    {slots.length ? <>
      <div className="spread flex-wrap">
        <span className="num break-all">{script.filename}</span>
        <div className="row flex-wrap">
          <button type="button" onClick={() => void copyCode(script.content)}><Copy aria-hidden />コピー</button>
          <button type="button" disabled={saving} onClick={() => void save()}><Download aria-hidden />{saving ? '保存中…' : '保存'}</button>
        </div>
      </div>
      <pre className="code-highlight num max-h-64" tabIndex={0} aria-label={`${tool} の出力`}>
        <code className={`language-${script.language}`}>{script.content}</code>
      </pre>
    </> : <p className="text-muted-foreground">スロットを追加すると設定を出力できます。</p>}
  </section>
}

export function TextureBudgetPanel() {
  const [slots, setSlots] = useState<TextureSlot[]>(() => [...presetDefaults.slots])
  const [presetId, setPresetId] = useState(presetDefaults.id)
  const [targetId, setTargetId] = useState<VramTargetId>(presetDefaults.targetId)
  const [hz, setHz] = useState<number>()
  const [selectedId, setSelectedId] = useState(presetDefaults.slots[0].id)
  const addButton = useRef<HTMLButtonElement>(null)

  const result = useMemo(() => evaluateTextureBudget(slots, targetId, hz), [slots, targetId, hz])
  const selectedIndex = slots.findIndex(slot => slot.id === selectedId)
  const selected = result.slotResults[selectedIndex]
  const rawCount = slots[selectedIndex]?.count
  const status = statuses[result.status]
  const compared = selected ? compareFormats(selected.width, selected.height, selected.mipmaps) : []

  function applyPreset(id: string) {
    const preset = TEXTURE_PRESETS.find(item => item.id === id)
    if (!preset) return
    setPresetId(id)
    setTargetId(preset.targetId)
    setHz(undefined)
    setSlots([...preset.slots])
    setSelectedId(preset.slots[0].id)
  }

  function update(patch: Partial<TextureSlot>) {
    setPresetId('')
    setSlots(current => current.map(slot => slot.id === selectedId ? { ...slot, ...patch } : slot))
  }

  function addSlot() {
    const id = crypto.randomUUID()
    const format = targetId === 'pcvr' ? 'bc7' : 'astc-6x6'
    setSlots(current => [...current, { id, name: '', usage: 'albedo', width: 1024, height: 1024, format, mipmaps: true, count: 1 }])
    setSelectedId(id)
    setPresetId('')
  }

  function removeSlot() {
    const index = slots.findIndex(slot => slot.id === selectedId)
    setSlots(current => current.filter(slot => slot.id !== selectedId))
    setSelectedId((slots[index + 1] ?? slots[index - 1])?.id ?? '')
    setPresetId('')
    addButton.current?.focus()
  }

  return <div className="split">
    <section className="panel scroll pad" aria-label="テクスチャ設定">
      <div className="stack">
        <h2>テクスチャ設定</h2>
        <label className="field">プリセット
          <select value={presetId} onChange={event => applyPreset(event.target.value)}>
            <option value="" disabled>カスタム</option>
            {TEXTURE_PRESETS.map(preset => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="field">ターゲット
            <select value={targetId} onChange={event => { setTargetId(event.target.value as VramTargetId); setHz(undefined); setPresetId('') }}>
              {Object.entries(VRAM_TARGETS).map(([id, target]) => <option key={id} value={id}>{target.name}</option>)}
            </select>
          </label>
          <label className="field">リフレッシュレート
            <select className="num" value={hz ?? ''} onChange={event => setHz(event.target.value ? Number(event.target.value) : undefined)}>
              <option value="">{VRAM_TARGETS[targetId].hz} Hz（標準）</option>
              {[60, 72, 80, 90, 120, 144].map(rate => <option key={rate} value={rate}>{rate} Hz</option>)}
            </select>
          </label>
        </div>
        <div className="spread flex-wrap border-t border-border pt-3">
          <h3>{digits(`スロット (${slots.length})`)}</h3>
          <button ref={addButton} type="button" onClick={addSlot}><Plus aria-hidden />追加</button>
        </div>
        {selected ? <>
          <label className="field">編集・比較するスロット
            <select value={selectedId} onChange={event => setSelectedId(event.target.value)}>
              {result.slotResults.map((slot, i) => <option key={slot.id} value={slot.id}>
                {slotName(slot, i)} · {formatBytes(slot.totalBytes)}
              </option>)}
            </select>
          </label>
          <label className="field">名前
            <input value={selected.name} maxLength={80} onChange={event => update({ name: event.target.value })} />
          </label>
          <label className="field">用途
            <select value={selected.usage} onChange={event => update({ usage: event.target.value as TextureSlot['usage'] })}>
              {Object.entries(usages).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {(['width', 'height'] as const).map(axis => <label key={axis} className="field">{axis === 'width' ? '幅 (px)' : '高さ (px)'}
              <select className="num" value={selected[axis]} onChange={event => update({ [axis]: Number(event.target.value) })}>
                {sizes.map(size => <option key={size}>{size}</option>)}
              </select>
            </label>)}
          </div>
          <label className="field">GPU フォーマット
            <select value={selected.format} onChange={event => update({ format: event.target.value as TextureFormatId })}>
              {formats.map(([id, format]) => <option key={id} value={id}>{format.label} · {format.description}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3 items-end">
            <label className="field">枚数
              <input className="num" type="number" min={1} max={Number.MAX_SAFE_INTEGER} step={1}
                value={rawCount === undefined || Number.isNaN(rawCount) ? '' : rawCount}
                onChange={event => update({ count: event.target.valueAsNumber })}
                onBlur={() => { if (rawCount !== selected.count) update({ count: selected.count }) }} />
            </label>
            <label className="min-h-9"><input type="checkbox" checked={selected.mipmaps}
              onChange={event => update({ mipmaps: event.target.checked })} />Mipmap</label>
          </div>
          <div className="spread flex-wrap">
            <span>スロット合計 <strong className="num">{formatBytes(selected.totalBytes)}</strong></span>
            <button type="button" className="destructive" onClick={removeSlot}><Trash2 aria-hidden />削除</button>
          </div>
        </> : <p className="text-muted-foreground">「追加」またはプリセットからスロットを作成できます。</p>}
      </div>
    </section>
    <section className="panel scroll pad" tabIndex={0} aria-label="VRAM 予算と画質比較">
      <div className="stack">
        <div role="status" aria-atomic="true" className="stack">
          <div className="spread flex-wrap"><h2>テクスチャ VRAM</h2><StatusIndicator tone={status.tone}>{status.label}</StatusIndicator></div>
          <div className="spread flex-wrap">
            <div className="num"><strong className="value">{formatBytes(result.totalBytes)}</strong> / {number(result.budgetMiB)} MiB</div>
            <span className="num">{number(result.budgetPercent)}%</span>
          </div>
          <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="block w-full h-2 rounded-sm" aria-hidden="true">
            <rect width="100" height="8" className="fill-surface-0" />
            <rect width={Math.min(result.budgetPercent, 100)} height="8" className={status.fill} />
            <line x1="80" x2="80" y1="0" y2="8" vectorEffect="non-scaling-stroke" className="stroke-border-strong" />
          </svg>
          <div className="spread flex-wrap">
            <span>推定フェッチ帯域</span>
            <strong className="num">{number(result.bandwidthGBps, 2)} GB/s · {result.hz} Hz</strong>
          </div>
        </div>
        <p className="text-muted-foreground">全テクスチャを毎フレームに1回読み出す想定です。Mipmap は容量を 4/3 倍で見積もります。</p>
        <ul className="list-disc pl-5 space-y-1">{result.advice.map(tip => <li key={tip}>{digits(tip)}</li>)}</ul>
        {selected && <>
          <TexturePreview width={selected.width} height={selected.height} format={selected.format} />
          <section className="stack border-t border-border pt-3">
            <h3>GPU フォーマット比較</h3>
            <table>
              <caption className="text-left text-muted-foreground mb-2">
                {digits(`${selected.width} × ${selected.height} px · 1 枚 · Mipmap ${selected.mipmaps ? 'あり' : 'なし'}`)}
              </caption>
              <thead><tr>
                <th scope="col">形式</th><th scope="col" className="text-right">bpp</th>
                <th scope="col" className="text-right">VRAM</th><th scope="col" className="text-right">RGBA8 比削減</th>
              </tr></thead>
              <tbody>{compared.map(row => {
                const format = TEXTURE_FORMATS[row.formatId]
                return <tr key={row.formatId} className={row.formatId === selected.format ? 'bg-surface-3' : undefined}>
                  <th scope="row">
                    {digits(format.label)}
                    {row.formatId === selected.format && <span className="block text-accent">選択中</span>}
                  </th>
                  <td className="num text-right">{number(format.bpp, 2)}</td>
                  <td className="num text-right">{formatBytes(row.bytes)}</td>
                  <td className="num text-right">{number(row.reductionPercent)}%</td>
                </tr>
              })}</tbody>
            </table>
          </section>
        </>}
        <PipelineOutput slots={slots} />
      </div>
    </section>
  </div>
}
