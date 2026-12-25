import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'
import { encodeRgbaToPng, generateVrchatTexture, VRCHAT_TEXTURE_PRESETS, type RgbaImage } from './vrchatTextures'

export type AtlasGrid = '2x2' | '4x4'
export type AtlasSize = 512 | 1024 | 2048
export type AtlasPadding = 0 | 2 | 4 | 8
export type AtlasSlotSource =
  | { kind: 'preset'; presetIndex: number }
  | { kind: 'custom'; image: RgbaImage }
  | { kind: 'empty' }
export type AtlasSlotInput = { id: string; name: string; source: AtlasSlotSource }
export type AtlasPackInput = {
  atlasName: string
  grid: AtlasGrid
  atlasSize: AtlasSize
  padding: AtlasPadding
  slots: AtlasSlotInput[]
}

function preset(atlasName: string, grid: AtlasGrid, indices: number[]): AtlasPackInput {
  return normalizeAtlasInput({
    atlasName, grid, atlasSize: 1024, padding: 4,
    slots: indices.map((presetIndex, i) => ({
      id: String(i + 1), name: VRCHAT_TEXTURE_PRESETS[presetIndex].name, source: { kind: 'preset', presetIndex },
    })),
  })
}

export const ATLAS_PRESETS = [
  preset('Quest アバター小物 2x2', '2x2', [0, 1, 2, 3]),
  preset('ワールドプロップ 2x2', '2x2', [4, 3, 0, 2]),
  preset('アイコン集 4x4', '4x4', [2, 2, 2, 2]),
]

function validSource(source?: AtlasSlotSource): AtlasSlotSource {
  if (source?.kind === 'preset' && Number.isInteger(source.presetIndex) && VRCHAT_TEXTURE_PRESETS[source.presetIndex]) return source
  if (source?.kind === 'custom') {
    const image = source.image
    if (image && Number.isInteger(image.width) && image.width > 0 && Number.isInteger(image.height) && image.height > 0
      && image.rgba?.length === image.width * image.height * 4) return source
  }
  return { kind: 'empty' }
}

export function normalizeAtlasInput(input: AtlasPackInput): AtlasPackInput {
  const grid = input.grid === '4x4' ? '4x4' : '2x2'
  return {
    atlasName: input.atlasName.trim() || 'TextureAtlas',
    grid,
    atlasSize: [512, 1024, 2048].includes(input.atlasSize) ? input.atlasSize : 1024,
    padding: [0, 2, 4, 8].includes(input.padding) ? input.padding : 4,
    slots: Array.from({ length: grid === '4x4' ? 16 : 4 }, (_, i) => {
      const slot = input.slots[i]
      return { id: slot?.id || String(i + 1), name: slot?.name.trim() || 'Slot ' + (i + 1), source: validSource(slot?.source) }
    }),
  }
}

// Clamp to the inner pixel centers first, so every padding sample duplicates
// the nearest resampled edge (including all four corners).
function axis(length: number, inner: number, padding: number) {
  return Array.from({ length: inner + 2 * padding }, (_, i) => {
    const pixel = Math.max(0, Math.min(inner - 1, i - padding))
    if (length > inner) {
      // Measure overlap in units of 1/inner source pixels to keep boundaries exact.
      const start = pixel * length
      const end = start + length
      const samples = []
      for (let index = Math.floor(start / inner); index * inner < end; index++) {
        const weight = Math.min(end, (index + 1) * inner) - Math.max(start, index * inner)
        samples.push({ index, weight })
      }
      return samples
    }
    const pos = Math.max(0, Math.min(length - 1, (pixel + 0.5) * length / inner - 0.5))
    const index = Math.floor(pos)
    const fraction = pos - index
    const samples = [{ index, weight: 1 - fraction }]
    if (fraction) samples.push({ index: index + 1, weight: fraction })
    return samples
  })
}

function blit(target: RgbaImage, src: RgbaImage, left: number, top: number, inner: number, padding: number) {
  const xs = axis(src.width, inner, padding)
  const ys = axis(src.height, inner, padding)
  const data = src.rgba
  for (let y = 0; y < ys.length; y++) {
    let dest = ((top + y) * target.width + left) * 4
    for (const col of xs) {
      let r = 0, g = 0, b = 0, alpha = 0, total = 0
      for (const sy of ys[y]) {
        for (const sx of col) {
          const offset = (sy.index * src.width + sx.index) * 4
          const weight = sy.weight * sx.weight
          const a = data[offset + 3] * weight
          r += data[offset] * a
          g += data[offset + 1] * a
          b += data[offset + 2] * a
          alpha += a
          total += weight
        }
      }
      target.rgba[dest++] = alpha ? Math.round(r / alpha) : 0
      target.rgba[dest++] = alpha ? Math.round(g / alpha) : 0
      target.rgba[dest++] = alpha ? Math.round(b / alpha) : 0
      target.rgba[dest++] = Math.round(alpha / total)
    }
  }
}

export function packTextureAtlas(input: AtlasPackInput) {
  const { atlasName, grid, atlasSize, padding, slots } = normalizeAtlasInput(input)
  const cols = grid === '4x4' ? 4 : 2
  const cellSize = atlasSize / cols
  const innerSize = cellSize - padding * 2
  const image = { width: atlasSize, height: atlasSize, rgba: new Uint8ClampedArray(atlasSize * atlasSize * 4) }
  const presets = new Map<number, RgbaImage>()
  const entries = slots.map(({ id, name, source }, i) => {
    const left = i % cols * cellSize
    const top = Math.floor(i / cols) * cellSize
    if (source.kind !== 'empty') {
      let tile: RgbaImage
      if (source.kind === 'custom') tile = source.image
      else {
        const index = source.presetIndex
        tile = presets.get(index) ?? generateVrchatTexture(VRCHAT_TEXTURE_PRESETS[index])
        presets.set(index, tile)
      }
      blit(image, tile, left, top, innerSize, padding)
    }
    const px = { x: left + padding, y: top + padding, width: innerSize, height: innerSize }
    const uMin = px.x / atlasSize
    const uMax = (px.x + px.width) / atlasSize
    const vMin = 1 - (px.y + px.height) / atlasSize
    const vMax = 1 - px.y / atlasSize
    return {
      id, name, kind: source.kind, px,
      uv: { uMin, vMin, uMax, vMax, scaleX: uMax - uMin, scaleY: vMax - vMin, offsetX: uMin, offsetY: vMin },
    }
  })
  const activeSlots = entries.filter(entry => entry.kind !== 'empty').length
  const stats = {
    activeSlots, totalSlots: slots.length,
    drawCallBefore: Math.max(1, activeSlots), drawCallAfter: 1, drawCallReduction: Math.max(0, activeSlots - 1),
    estimatedPcVramMiB: atlasSize * atlasSize * 4 / 3 / 1048576,
    estimatedQuestVramMiB: atlasSize * atlasSize * (16 / 36) * 4 / 3 / 1048576,
  }
  const png = encodeRgbaToPng(atlasSize, atlasSize, image.rgba)
  return { atlasName, grid, atlasSize, padding, cellSize, innerSize, image, png, entries, stats }
}

export function generateAtlasUnityBundle(result: ReturnType<typeof packTextureAtlas>): GeneratedFile[] {
  const { atlasName, grid, atlasSize, padding, cellSize, innerSize, entries, stats } = result
  const stem = unityPackageStem(atlasName, 'TextureAtlas')
  const className = stem + '_AtlasSetupEditor'
  const png = stem + '_Atlas.png'
  const map = { atlasName, grid, atlasSize, padding, cellSize, innerSize, png, unityUvOrigin: 'bottom-left', entries, stats }
  const script = `using UnityEditor;
using UnityEngine;

public static class ${className}
{
    // Row-major slot order. Rect.position = offset, Rect.size = scale.
    public static readonly Rect[] UvRects = {
${entries.map(({ uv }) => `        new Rect(${uv.offsetX}f, ${uv.offsetY}f, ${uv.scaleX}f, ${uv.scaleY}f),`).join('\n')}
    };

    [MenuItem("VRForge/Atlas/${stem}")]
    public static void Setup()
    {
        const string path = "Assets/VRForge/Atlas/${stem}/${png}";
        var importer = AssetImporter.GetAtPath(path) as TextureImporter;
        if (importer == null) { Debug.LogError("Atlas missing: " + path); return; }
        importer.maxTextureSize = ${atlasSize};
        importer.mipmapEnabled = true;
        importer.wrapMode = TextureWrapMode.Clamp;
        var android = importer.GetPlatformTextureSettings("Android");
        android.name = "Android";
        android.overridden = true;
        android.maxTextureSize = ${atlasSize};
        android.format = TextureImporterFormat.ASTC_6x6;
        importer.SetPlatformTextureSettings(android);
        importer.SaveAndReimport();

        const string matPath = "Assets/VRForge/Atlas/${stem}/${stem}_Atlas.mat";
        var material = AssetDatabase.LoadAssetAtPath<Material>(matPath);
        if (material == null)
        {
            var shader = Shader.Find("VRChat/Mobile/Toon Lit") ?? Shader.Find("Standard");
            if (shader == null) { Debug.LogError("Atlas shader missing"); return; }
            material = new Material(shader);
            AssetDatabase.CreateAsset(material, matPath);
        }
        material.mainTexture = AssetDatabase.LoadAssetAtPath<Texture2D>(path);
        EditorUtility.SetDirty(material);
        AssetDatabase.SaveAssets();
        Selection.activeObject = material;
    }
}
`
  const guide = `# Unity アトラス設定

1. unitypackage をインポートします。ZIP の場合は Assets/VRForge/Atlas/${stem}/ に展開してください。
2. VRForge/Atlas/${stem} を実行し、${png} のミップマップと Android の ASTC 6×6 を設定して共有マテリアルを作成します。
3. 元の UV（0〜1）を各領域に合わせて「UV × Scale + Offset」で変換し、メッシュに焼き込みます。原点は左下、スロット順は左上から右へ進みます。

| 番号 | スロット | Offset X | Offset Y | Scale X | Scale Y |
|---|---|---:|---:|---:|---:|
${entries.map(({ name, kind, uv }, i) => `| ${i + 1} | ${kind === 'empty' ? '空' : name.replace(/[|\r\n<>]/g, ' ')} | ${uv.offsetX} | ${uv.offsetY} | ${uv.scaleX} | ${uv.scaleY} |`).join('\n')}

## Quest の DrawCall 削減

同じシェーダーと描画設定の面を単一のサブメッシュにまとめ、共有マテリアルを割り当てると、DrawCall は推定 ${stats.drawCallBefore} → 1 です。
画像の統合だけでは描画回数は減りません。Quest 対応シェーダーを確認し、Frame Debugger で実測してください。
遠景で色が混ざる場合は余白を増やしてください。
`
  return [
    { filename: stem + '_AtlasUvMap.json', language: 'json', content: JSON.stringify(map, null, 2) },
    { filename: stem + '_AtlasSetupEditor.cs', language: 'csharp', content: script },
    { filename: stem + '_AtlasGuide.md', language: 'markdown', content: guide },
  ]
}
