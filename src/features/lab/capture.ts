import { Vector2, type WebGLRenderer, type PerspectiveCamera } from 'three'
import { renderLabScene, type LabSceneController, type InstrumentReadout } from './scenes/types'
export const corners = ['title', 'stack', 'axes', 'time'] as const
export function group(rows: InstrumentReadout[], corner: string) {
  return rows.filter((r) =>
    corner === 'stack' ? !['title', 'axes', 'time'].includes(r.id) : r.id === corner,
  )
}
export async function capture(
  renderer: WebGLRenderer,
  camera: PerspectiveCamera,
  controller: LabSceneController,
  rows: InstrumentReadout[],
  factor: number,
  include: boolean,
) {
  const source = renderer.domElement,
    w = source.clientWidth,
    h = source.clientHeight
  if (!w || !h) throw Error('撮影範囲を表示してください')
  const size = renderer.getSize(new Vector2())
  const dpr = renderer.getPixelRatio()
  const scale = Math.min(factor * dpr, 3840 / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx || renderer.getContext().isContextLost()) throw Error('描画コンテキストを利用できません')
  try {
    renderer.setDrawingBufferSize(canvas.width, canvas.height, 1)
    renderLabScene(renderer, camera, controller)
    ctx.drawImage(source, 0, 0)
  } finally {
    renderer.setDrawingBufferSize(size.x, size.y, dpr)
    renderLabScene(renderer, camera, controller)
  }
  if (include) {
    const styles = getComputedStyle(document.documentElement)
    const color = (name: string) => styles.getPropertyValue('--color-' + name).trim()
    ctx.scale(scale, scale)
    ctx.font = '500 12px "JetBrains Mono","IBM Plex Sans JP"'
    for (const corner of corners) {
      const items = group(rows, corner)
      if (!items.length) continue
      const width =
        Math.ceil(
          Math.max(...items.map((r) => ctx.measureText([r.label, r.value, r.unit].join(' ')).width)),
        ) + (corner === 'axes' ? 68 : 38)
      const height = corner === 'axes' ? 84 : items.length * 22 + 12,
        x = corner === 'stack' || corner === 'time' ? w - width - 12 : 12,
        y = corner === 'axes' || corner === 'time' ? h - height - 12 : 12
      ctx.fillStyle = 'rgb(7 8 10 / .88)'
      ctx.strokeStyle = color('border')
      ctx.beginPath()
      ctx.roundRect(x, y, width, height, 4)
      ctx.fill()
      ctx.stroke()
      items.forEach((r, i) => {
        const baseline = r.axes ? y + 46 : y + 22 + i * 22,
          warning = r.level === 'warning'
        ctx.fillStyle = color(warning ? 'warning' : 'muted-foreground')
        if (r.axes) {
          ctx.save()
          ctx.translate(x + 46, y + 42)
          ctx.textAlign = 'center'
          for (const a of r.axes) {
            ctx.strokeStyle = ctx.fillStyle = a.color
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(0, 0)
            ctx.lineTo(a.x, a.y)
            ctx.stroke()
            ctx.fillText(a.name, a.x * 1.43, a.y * 1.43 + 4)
          }
          ctx.restore()
        } else ctx.fillText((warning ? '! ' : '') + r.label, x + 10, baseline)
        const unit = r.unit ? ' ' + r.unit : ''
        const end = x + width - 10
        ctx.textAlign = 'right'
        ctx.fillText(unit, end, baseline)
        ctx.fillStyle = color(warning ? 'warning' : corner === 'stack' && !i ? 'accent' : 'foreground')
        ctx.fillText(r.value, end - ctx.measureText(unit).width, baseline)
        ctx.textAlign = 'left'
      })
    }
  }
  const pngBase64 = await new Promise<string>((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(Error('PNG を作成できません'))
        return
      }
      const reader = new FileReader()
      reader.onerror = () => reject(reader.error)
      reader.onload = () => resolve(String(reader.result))
      reader.readAsDataURL(blob)
    }, 'image/png'),
  )
  return { pngBase64, width: canvas.width, height: canvas.height, includeOverlay: include }
}
