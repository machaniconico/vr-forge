import { MODEL_AUDIT_CATEGORY } from '../data/catalog'
import { formatTimestamp } from './display'
import type { Snapshot } from './portfolioBuilder'

export const sceneNames = new Map([
  ['stereo', 'Stereo Frustum'],
  ['coordinates', 'Coord / Quaternion'],
  ['locomotion', 'Locomotion'],
  ['gpu', 'GPU Profiler'],
  ['avatar-scale-lighting', 'Avatar Scale & Light'],
  ['overdraw-ffr', 'Overdraw & FFR'],
  ['passthrough-depth-anchor', 'Passthrough Depth & Anchor'],
  ['shader', 'VR シェーダー'],
  [MODEL_AUDIT_CATEGORY, 'GLB / VRM 監査'],
])

export const snapshotTitle = (shot: Snapshot) =>
  (sceneNames.get(shot.sceneId) ?? (shot.alt || '画像')) + ' ' + formatTimestamp(shot.capturedAt)

type ExternalScreenshot = Pick<Snapshot, 'width' | 'height' | 'alt' | 'pngBase64'>
  & Partial<Pick<Snapshot, 'headsetId' | 'capturedAt'>>

export function createExternalScreenshot({
  width, height, alt, pngBase64, headsetId = '', capturedAt = new Date().toISOString(),
}: ExternalScreenshot): Snapshot {
  return {
    id: crypto.randomUUID(), sceneId: 'external', params: {}, headsetId, capturedAt,
    width, height, alt, includeOverlay: false, pngBase64,
  }
}

export async function importScreenshot(file: File): Promise<Snapshot> {
  if (!['image/png', 'image/webp'].includes(file.type)) throw Error('PNG または WebP を選択してください')
  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    if (!context) throw Error('画像を変換できませんでした')
    context.drawImage(image, 0, 0)
    const pngBase64 = canvas.toDataURL('image/png')
    if (!pngBase64.startsWith('data:image/png;base64,')) throw Error('画像のサイズが大きすぎます')
    return createExternalScreenshot({
      capturedAt: new Date(file.lastModified).toISOString(),
      width: image.width,
      height: image.height,
      alt: file.name,
      pngBase64,
    })
  } finally {
    image.close()
  }
}
