import type { GeneratedFile } from './generators'
import { unityPackageStem, type UnityPackageEntry } from './unityPackage'
import { encodeRgbaToPng, parseHexColor, rgbHex, type RgbaImage } from './vrchatTextures'

export type ShaderFamily = 'liltoon' | 'poiyomi' | 'vrchat-mobile-toon'
export interface ShaderPresetInput {
  presetName: string
  shaderFamily: ShaderFamily
  questCompatible: boolean
  baseColorHex: string
  shadowColorHex: string
  shadowBorder: number
  shadowBlur: number
  outlineEnabled: boolean
  outlineColorHex: string
  outlineWidth: number
  rimEnabled: boolean
  rimColorHex: string
  rimBorder: number
  rimPower: number
  matcapEnabled: boolean
  matcapBlend: number
  matcapTintHex: string
  emissionEnabled: boolean
  emissionColorHex: string
  emissionStrength: number
}

const skin: ShaderPresetInput = {
  presetName: 'アニメ肌・ソフト影', shaderFamily: 'liltoon', questCompatible: false,
  baseColorHex: rgbHex(0xffdfcd), shadowColorHex: rgbHex(0xd58989), shadowBorder: 0.52, shadowBlur: 0.22,
  outlineEnabled: true, outlineColorHex: rgbHex(0x683945), outlineWidth: 0.09,
  rimEnabled: true, rimColorHex: rgbHex(0xffecd6), rimBorder: 0.56, rimPower: 2,
  matcapEnabled: false, matcapBlend: 0.45, matcapTintHex: rgbHex(0xfff3e3),
  emissionEnabled: false, emissionColorHex: rgbHex(0xff9468), emissionStrength: 1,
}

export const SHADER_PRESETS: ShaderPresetInput[] = [
  skin,
  {
    ...skin, presetName: 'サイバー衣装・発光リム', shaderFamily: 'poiyomi',
    baseColorHex: rgbHex(0x342b66), shadowColorHex: rgbHex(0x150e31), shadowBlur: 0.04,
    outlineColorHex: rgbHex(0x120a2a), rimColorHex: rgbHex(0x4cffff), rimBorder: 0.35,
    emissionEnabled: true, emissionColorHex: rgbHex(0x125bff), emissionStrength: 1.8,
  },
  {
    ...skin, presetName: 'メタリック小物・MatCap', baseColorHex: rgbHex(0x697f97),
    shadowColorHex: rgbHex(0x283042), outlineEnabled: false, rimColorHex: rgbHex(0xc6dcff),
    matcapEnabled: true, matcapBlend: 0.9, matcapTintHex: rgbHex(0xdef7ff),
  },
  {
    ...skin, presetName: 'Quest 軽量トゥーン', shaderFamily: 'vrchat-mobile-toon', questCompatible: true,
    baseColorHex: rgbHex(0x62dbc2), outlineEnabled: false, rimEnabled: false,
  },
]

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
function color(value: string, fallback: string) {
  const [r, g, b] = parseHexColor(value, parseHexColor(fallback))
  return rgbHex((r << 16) | (g << 8) | b)
}

export function normalizeShaderPresetInput(input: ShaderPresetInput): ShaderPresetInput {
  const bounded = (n: number, fallback: number, min = 0, max = 1) =>
    Number.isFinite(n) ? clamp(n, min, max) : fallback
  const family = input.shaderFamily
  return {
    presetName: typeof input.presetName === 'string' && input.presetName.trim() ? input.presetName.trim() : 'ShaderPreset',
    shaderFamily: family === 'poiyomi' || family === 'vrchat-mobile-toon' ? family : 'liltoon',
    questCompatible: input.questCompatible === true,
    baseColorHex: color(input.baseColorHex, skin.baseColorHex),
    shadowColorHex: color(input.shadowColorHex, skin.shadowColorHex),
    shadowBorder: bounded(input.shadowBorder, skin.shadowBorder),
    shadowBlur: bounded(input.shadowBlur, skin.shadowBlur),
    outlineEnabled: input.outlineEnabled === true,
    outlineColorHex: color(input.outlineColorHex, skin.outlineColorHex),
    outlineWidth: bounded(input.outlineWidth, skin.outlineWidth, 0, 0.5),
    rimEnabled: input.rimEnabled === true,
    rimColorHex: color(input.rimColorHex, skin.rimColorHex),
    rimBorder: bounded(input.rimBorder, skin.rimBorder),
    rimPower: bounded(input.rimPower, skin.rimPower, 0.5, 8),
    matcapEnabled: input.matcapEnabled === true,
    matcapBlend: bounded(input.matcapBlend, skin.matcapBlend),
    matcapTintHex: color(input.matcapTintHex, skin.matcapTintHex),
    emissionEnabled: input.emissionEnabled === true,
    emissionColorHex: color(input.emissionColorHex, skin.emissionColorHex),
    emissionStrength: bounded(input.emissionStrength, skin.emissionStrength, 0, 5),
  }
}

export function renderShaderPreviewSphere(input: ShaderPresetInput, size = 256): RgbaImage {
  const p = normalizeShaderPresetInput(input)
  const mobile = p.shaderFamily === 'vrchat-mobile-toon'
  const width = Number.isFinite(size) ? clamp(Math.round(size), 1, 1024) : 256
  const rgba = new Uint8ClampedArray(width * width * 4)
  const base = parseHexColor(p.baseColorHex)
  const shadow = mobile ? base.map(v => v * 0.62) : parseHexColor(p.shadowColorHex)
  const outline = parseHexColor(p.outlineColorHex)
  const rim = parseHexColor(p.rimColorHex)
  const tint = parseHexColor(p.matcapTintHex)
  const emission = parseHexColor(p.emissionColorHex)
  const glow = !mobile && p.emissionEnabled ? p.emissionStrength : 0
  const ring = !mobile && p.outlineEnabled ? p.outlineWidth * 0.26 : 0
  const radius = width * 0.39
  const backdrop = [27, 29, 34]
  for (let y = 0; y < width; y++) {
    const ny = (y + 0.5 - width / 2) / radius
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5 - width / 2) / radius
      const d = Math.sqrt(nx * nx + ny * ny)
      const i = (y * width + x) * 4
      rgba[i + 3] = 255
      const surface = clamp((1 - d) * radius + 0.5)
      const edge = clamp((1 + ring - d) * radius + 0.5) - surface
      const halo = glow * 0.24 * Math.exp(-12 * Math.max(0, d - 1))
      for (let c = 0; c < 3; c++) {
        rgba[i + c] = (backdrop[c] + emission[c] * halo) * (1 - surface - edge) + outline[c] * edge
      }
      if (!surface) continue
      const nz = Math.sqrt(Math.max(0, 1 - d * d))
      const light = 0.5 + 0.5 * (-0.55 * nx - 0.7 * ny + 0.45 * nz)
      const t = clamp(0.5 + (light - (mobile ? 0.5 : p.shadowBorder)) / (mobile ? 0.05 : Math.max(0.0001, p.shadowBlur)))
      const lit = t * t * (3 - 2 * t)
      const fresnel = !mobile && p.rimEnabled
        ? Math.pow(clamp((1 - nz) / (0.25 + p.rimBorder)), p.rimPower) : 0
      // Approximate a studio softbox and a reflected strip in view-normal space.
      const sheen = !mobile && p.matcapEnabled ? p.matcapBlend * (
        Math.exp(-8 * (nx + 0.38) ** 2 - 35 * (ny + 0.48) ** 2)
        + 0.55 * Math.exp(-90 * (ny - 0.48 + nx * nx * 0.3) ** 2)
      ) : 0
      for (let c = 0; c < 3; c++) {
        const diffuse = shadow[c] + (base[c] - shadow[c]) * lit
        const shaded = diffuse * (1 - fresnel) + rim[c] * fresnel + tint[c] * sheen + emission[c] * glow * 0.3
        rgba[i + c] += surface * Math.min(255, shaded)
      }
    }
  }
  return { width, height: width, rgba }
}

const mobileShader = 'VRChat/Mobile/Toon Lit'
export function shaderDiagnostics(p: ShaderPresetInput) {
  const compatible = p.shaderFamily === 'vrchat-mobile-toon'
  const warnings = p.questCompatible && !compatible
    ? [`選択中のシェーダーは PC 専用です。Quest 版には ${mobileShader} へのフォールバックを推奨します。`] : []
  const notes: string[] = []
  if (compatible) notes.push('Mobile Toon Lit はベース色のみ設定します。影の調整・輪郭線・リムライト・MatCap・発光は非対応です。')
  if (p.shaderFamily === 'poiyomi') notes.push('影の境界・ぼかし・リムの指数はプレビュー専用です。')
  if (!compatible && p.matcapEnabled) notes.push('MatCap の反射はイメージです。Unity で MatCap テクスチャを指定してください。')
  return { requested: p.questCompatible, compatible, fallback: mobileShader, warnings, notes }
}

// Unity Color components, including HDR intensity for lilToon and MatCap opacity.
function rgbaColor(hex: string, alpha = 1, strength = 1) {
  return [...parseHexColor(hex).map(v => v / 255 * strength), alpha]
}

function shaderSettings(p: ShaderPresetInput): { names: string[]; properties: Record<string, number | number[]> } {
  const base = { _Color: rgbaColor(p.baseColorHex) }
  if (p.shaderFamily === 'vrchat-mobile-toon') return { names: [mobileShader], properties: base }
  const matcap = rgbaColor(p.matcapTintHex, p.matcapBlend)
  if (p.shaderFamily === 'poiyomi') return {
    names: ['.poiyomi/Poiyomi Toon', 'Poiyomi/Poiyomi Toon'],
    properties: {
      ...base, _EnableOutlines: Number(p.outlineEnabled), _LineColor: rgbaColor(p.outlineColorHex),
      _LineWidth: p.outlineWidth, _EnableRimLighting: Number(p.rimEnabled), _RimLightColor: rgbaColor(p.rimColorHex),
      _RimWidth: 1 - p.rimBorder, _MatcapEnable: Number(p.matcapEnabled), _MatcapColor: matcap,
      _EnableEmission: Number(p.emissionEnabled), _EmissionColor: rgbaColor(p.emissionColorHex),
      _EmissionStrength: p.emissionStrength,
    },
  }
  return {
    names: [p.outlineEnabled ? 'Hidden/lilToonOutline' : 'lilToon'],
    properties: {
      ...base, _OutlineColor: rgbaColor(p.outlineColorHex), _OutlineWidth: p.outlineEnabled ? p.outlineWidth : 0,
      _RimColor: rgbaColor(p.rimColorHex), _UseShadow: 1, _ShadowColor: rgbaColor(p.shadowColorHex),
      _ShadowBorder: p.shadowBorder, _ShadowBlur: p.shadowBlur,
      _UseRim: Number(p.rimEnabled), _RimBorder: p.rimBorder, _RimFresnelPower: p.rimPower,
      _UseMatCap: Number(p.matcapEnabled), _MatCapColor: matcap,
      _UseEmission: Number(p.emissionEnabled), _EmissionColor: rgbaColor(p.emissionColorHex, 1, p.emissionStrength),
    },
  }
}

function encodeBaseColorPng(hex: string): Uint8Array {
  const size = 16
  const pixel = [...parseHexColor(hex), 255]
  const rgba = new Uint8Array(size * size * pixel.length)
  for (let offset = 0; offset < rgba.length; offset += pixel.length) rgba.set(pixel, offset)
  return encodeRgbaToPng(size, size, rgba)
}

export function generateShaderPresetBundle(input: ShaderPresetInput) {
  const p = normalizeShaderPresetInput(input)
  const stem = unityPackageStem(p.presetName, 'ShaderPreset')
  const { names, properties } = shaderSettings(p)
  const quest = shaderDiagnostics(p)
  const folder = `Assets/VRForge/Shaders/${stem}`
  const baseColorPng = {
    relativePath: `${stem}_BaseColor.png`, content: encodeBaseColorPng(p.baseColorHex), textureRole: 'albedo',
  } satisfies UnityPackageEntry
  const menu = `VRForge/Shader/${stem}/Create Material`
  const find = (name: string) => `Shader.Find("${name}")`
  const findNext = (name: string) => `shader = shader == null ? ${find(name)} : shader;`
  const fallbackNames = quest.compatible ? ['Standard'] : ['Standard', mobileShader]
  const setters = Object.entries(properties).map(([key, value]) => {
    const setter = typeof value === 'number' ? `SetFloat("${key}", ${value}f)`
      : `SetColor("${key}", new Color(${value.map(v => v + 'f').join(', ')}))`
    return `        if (mat.HasProperty("${key}")) mat.${setter};`
  })
  const script = `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class ${stem}_ShaderPresetEditor
{
    static void EnsureFolder(string path)
    {
        var parts = path.Split('/');
        var parent = parts[0];
        for (int i = 1; i < parts.Length; i++)
        {
            var part = parts[i];
            var current = parent + "/" + part;
            if (!AssetDatabase.IsValidFolder(current)) AssetDatabase.CreateFolder(parent, part);
            parent = current;
        }
    }

    [MenuItem("${menu}")]
    public static void CreateMaterial()
    {
        var shader = ${find(names[0])};${names.slice(1).map(name => `\n        ${findNext(name)}`).join('')}
        if (shader == null)
        {
${fallbackNames.map(name => `            ${findNext(name)}`).join('\n')}
            if (shader == null)
            {
                Debug.LogError("VRForge: シェーダーが見つかりません。");
                return;
            }
            Debug.LogWarning("VRForge: 代替シェーダーを使用します " + shader.name);
        }
        var mat = new Material(shader);
${setters.join('\n')}
        const string folder = "${folder}";
        const string baseTexFile = "${baseColorPng.relativePath}";
        if (!mat.HasProperty("_Color") || shader.name == "${mobileShader}")
        {
            var baseTex = AssetDatabase.LoadAssetAtPath<Texture2D>(folder + "/" + baseTexFile);
            if (baseTex == null)
                Debug.LogWarning("VRForge: BaseColor PNG が見つかりません。 " + folder + "/" + baseTexFile);
            else if (mat.HasProperty("_MainTex"))
                mat.SetTexture("_MainTex", baseTex);
        }
        EnsureFolder(folder);
        var path = AssetDatabase.GenerateUniqueAssetPath(folder + "/${stem}.mat");
        AssetDatabase.CreateAsset(mat, path);
        AssetDatabase.SaveAssets();
        Selection.activeObject = mat;
    }
}
#endif
`
  const guide = `# ${stem} マテリアル設定

1. Unity に VRChat SDK と対象シェーダー（${names.join(' / ')}）を導入します。
2. unitypackage をインポートするか、直接配置します。手動の場合は ZIP を ${folder} に展開し、Editor フォルダーの構成を保ちます。
3. コンパイル後、メニューの ${menu} を実行します。
4. ${folder} に作成された .mat を Renderer に割り当て、Inspector で色と各効果を確認します。既存ファイルは上書きしません。

シェーダーが見つからない場合は ${fallbackNames.join("、次に ")} を試します。存在しないプロパティはスキップします。
JSON の色は RGBA 配列です。球体は簡易表示で、実際の見た目は照明やシェーダーのバージョンで変わります。
${quest.notes.join('\n')}

## Quest 対応

${quest.warnings.join('\n')}
Quest 用には ${mobileShader} を選んで別のマテリアルを作成し、Android 版に割り当ててください。
Quest 対応のチェックは診断用です。自動で切り替わりません。Standard は Quest 用に使用しないでください。
`
  const files: GeneratedFile[] = [
    { filename: stem + '_ShaderPresetEditor.cs', language: 'csharp', content: script },
    { filename: stem + '_ShaderPreset.json', language: 'json',
      content: JSON.stringify({ input: p, shader: names[0], shaderNames: names, properties, quest }, null, 2) },
    { filename: stem + '_ShaderPresetGuide.md', language: 'markdown', content: guide },
  ]
  return { stem, files, baseColorPng }
}
