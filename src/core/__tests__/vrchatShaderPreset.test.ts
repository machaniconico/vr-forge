import { crc32, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '../unityPackage'
import { encodeRgbaToPng, pngToDataUrl, rgbHex } from '../vrchatTextures'
import {
  generateShaderPresetBundle, normalizeShaderPresetInput, renderShaderPreviewSphere,
  SHADER_PRESETS, type ShaderPresetInput,
} from '../vrchatShaderPreset'

const [skin, cyber, metal, mobile] = SHADER_PRESETS
function bundle(input: ShaderPresetInput) {
  const { files: [cs, json, md] } = generateShaderPresetBundle(input)
  return { script: cs.content, data: JSON.parse(json.content), guide: md.content }
}

describe('shader material setup', () => {
  it.each([
    [skin, 'Hidden/lilToonOutline', '_Color _UseShadow _ShadowColor _ShadowBorder _ShadowBlur _OutlineColor _OutlineWidth _UseRim _RimColor _RimBorder _RimFresnelPower _UseMatCap _MatCapColor _UseEmission _EmissionColor'],
    [cyber, '.poiyomi/Poiyomi Toon', '_Color _EnableOutlines _LineColor _LineWidth _EnableRimLighting _RimLightColor _RimWidth _MatcapEnable _MatcapColor _EnableEmission _EmissionColor _EmissionStrength'],
    [mobile, 'VRChat/Mobile/Toon Lit', '_Color'],
  ] as const)('guards all properties for %s', (input, name, keys) => {
    const { script, data } = bundle(input)
    const stem = unityPackageStem(input.presetName)
    expect(script).toContain(`[MenuItem("VRForge/Shader/${stem}/Create Material")]`)
    expect(script).toContain(`Shader.Find("${name}")`)
    expect(script).toContain('Shader.Find("VRChat/Mobile/Toon Lit")')
    expect(script).toContain('Shader.Find("Standard")')
    expect(script).toContain(`const string folder = "Assets/VRForge/Shaders/${stem}";`)
    expect(script).toContain(`GenerateUniqueAssetPath(folder + "/${stem}.mat")`)
    expect(script).not.toContain('??')
    expect(script).toContain('AssetDatabase.CreateAsset(mat, path)')
    expect(data.shader).toBe(name)
    expect(Object.keys(data.properties).sort()).toEqual(keys.split(' ').sort())
    for (const key of keys.split(' ')) {
      const setter = Array.isArray(data.properties[key]) ? 'SetColor' : 'SetFloat'
      expect(script).toContain(`if (mat.HasProperty("${key}")) mat.${setter}("${key}",`)
    }
  })

  it('maps intensity, blend and outline variants', () => {
    const { script, data } = bundle({ ...metal, emissionEnabled: true, emissionStrength: 3, emissionColorHex: rgbHex(0xff0000) })
    expect(script).toContain('Shader.Find("lilToon")')
    expect(data.properties._EmissionColor).toEqual([3, 0, 0, 1])
    expect(data.properties._MatCapColor[3]).toBe(metal.matcapBlend)
    expect(data.properties._OutlineWidth).toBe(0)
    expect(bundle(cyber).script).toContain('shader == null ? Shader.Find("Poiyomi/Poiyomi Toon") : shader')
    expect(bundle(cyber).data.properties._EmissionStrength).toBe(cyber.emissionStrength)
  })

  it.each([true, false])('sets Poiyomi feature toggles to 1 or 0 (%s)', enabled => {
    expect(bundle({
      ...cyber, outlineEnabled: enabled, rimEnabled: enabled, matcapEnabled: enabled, emissionEnabled: enabled,
    }).data.properties).toMatchObject({
      _EnableOutlines: Number(enabled), _EnableRimLighting: Number(enabled),
      _MatcapEnable: Number(enabled), _EnableEmission: Number(enabled),
    })
  })

  it.each([skin, cyber])('warns only when Quest is requested on PC shaders', input => {
    expect(bundle(input).data.quest.warnings).toEqual([])
    const { data, guide } = bundle({ ...input, questCompatible: true })
    expect(data.quest.compatible).toBe(false)
    expect(data.quest.warnings[0]).toContain('VRChat/Mobile/Toon Lit')
    expect(guide).toContain(data.quest.warnings[0])
  })

  it('explains mobile limitations', () => {
    expect(bundle(mobile).data.quest).toMatchObject({ compatible: true, warnings: [] })
    expect(bundle(mobile).guide).toMatch(/輪郭線.*リムライト.*発光.*非対応/)
  })

  it('creates missing folders before choosing a material path and creating the asset', () => {
    const { script } = bundle(skin)
    expect(script).toContain('static void EnsureFolder(string path)')
    expect(script).toContain('if (!AssetDatabase.IsValidFolder(current)) AssetDatabase.CreateFolder(parent, part)')
    expect(script).toMatch(/AssetDatabase\.CreateFolder[\s\S]*EnsureFolder\(folder\);\s+var path = AssetDatabase\.GenerateUniqueAssetPath[^;]+;\s+AssetDatabase\.CreateAsset/)
  })

  it.each([skin, cyber])('tries Standard before Mobile Toon Lit for $shaderFamily', input => {
    const { script } = bundle(input)
    const shaders = [...script.matchAll(/Shader\.Find\("([^"]+)"\)/g)].map(match => match[1])
    expect(shaders.slice(-2)).toEqual(['Standard', 'VRChat/Mobile/Toon Lit'])
  })

  it.each([skin, cyber, mobile])('bundles a solid 16×16 PNG and handles Mobile Toon Lit for $shaderFamily', input => {
    const { stem, files: [cs], baseColorPng } = generateShaderPresetBundle({ ...input, baseColorHex: '#12a4c8' })
    expect(baseColorPng.relativePath).toBe(`${stem}_BaseColor.png`)
    expect(cs.content).toContain(`const string baseTexFile = "${baseColorPng.relativePath}";`)
    expect(cs.content).toContain('if (!mat.HasProperty("_Color") || shader.name == "VRChat/Mobile/Toon Lit")')
    expect(cs.content).toContain('AssetDatabase.LoadAssetAtPath<Texture2D>(folder + "/" + baseTexFile)')
    expect(cs.content).toMatch(/if \(baseTex == null\)\s+Debug\.LogWarning\("VRForge: BaseColor PNG/)
    expect(cs.content).toContain('mat.SetTexture("_MainTex", baseTex)')
    const bytes = Buffer.from(baseColorPng.content)
    expect([...bytes.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    let offset = 8
    for (const type of ['IHDR', 'IDAT', 'IEND']) {
      const length = bytes.readUInt32BE(offset)
      expect(bytes.toString('ascii', offset + 4, offset + 8)).toBe(type)
      const end = offset + 8 + length
      expect(bytes.readUInt32BE(end)).toBe(crc32(bytes.subarray(offset + 4, end)))
      const data = bytes.subarray(offset + 8, end)
      if (type === 'IHDR') expect([...data]).toEqual([0, 0, 0, 16, 0, 0, 0, 16, 8, 6, 0, 0, 0])
      if (type === 'IDAT') {
        const row = [0, ...Array.from({ length: 16 }, () => [0x12, 0xa4, 0xc8, 255]).flat()]
        expect(inflateSync(data)).toEqual(Buffer.from(Array.from({ length: 16 }, () => row).flat()))
      }
      if (type === 'IEND') expect(length).toBe(0)
      offset = end + 4
    }
    expect(offset).toBe(bytes.length)
  })

  it('normalizes malformed inputs and bounds', () => {
    const p = normalizeShaderPresetInput({
      ...cyber, presetName: ' ', shaderFamily: 'invalid' as ShaderPresetInput['shaderFamily'],
      baseColorHex: 'oops', rimColorHex: 'abc', shadowBorder: NaN, shadowBlur: -1, outlineWidth: 1,
      rimPower: Infinity, rimBorder: 2, matcapBlend: 3, emissionStrength: 10,
    })
    expect(p).toMatchObject({
      presetName: 'ShaderPreset', shaderFamily: 'liltoon', baseColorHex: skin.baseColorHex,
      rimColorHex: rgbHex(0xaabbcc), shadowBorder: skin.shadowBorder, shadowBlur: 0, outlineWidth: 0.5,
      rimPower: skin.rimPower, rimBorder: 1, matcapBlend: 1, emissionStrength: 5,
    })
    expect(normalizeShaderPresetInput({ ...p, rimPower: -1 }).rimPower).toBe(0.5)
    expect(normalizeShaderPresetInput({ ...p, rimPower: 9 }).rimPower).toBe(8)
  })

  it('disambiguates Unicode names and routes only scripts into Editor for package and deploy', () => {
    const stems = ['銀の指輪', '金の指輪'].map((presetName, index) => {
      const stem = unityPackageStem(presetName, 'ShaderPreset')
      const rootFolder = 'Assets/VRForge/Shaders/' + stem
      const { files, baseColorPng } = generateShaderPresetBundle({ ...(index === 0 ? skin : mobile), presetName })
      const entries = [...files.map(({ filename, content }) => ({ relativePath: filename, content })),
        baseColorPng]
      const relativePaths = ['Editor/' + stem + '_ShaderPresetEditor.cs', stem + '_ShaderPreset.json', stem + '_ShaderPresetGuide.md']
      relativePaths.push(stem + '_BaseColor.png')
      const paths = relativePaths.map(path => rootFolder + '/' + path)
      const { manifest } = buildUnityPackage(entries.map(unityEntry), { rootFolder })
      expect(manifest.map(item => item.assetPath).sort()).toEqual([...paths].sort())
      expect(buildUnityDeployFiles(entries, rootFolder).map(file => file.relativePath).sort())
        .toEqual(paths.flatMap(path => [path, path + '.meta']).sort())
      return stem
    })
    expect(stems[0]).not.toBe(stems[1])
  })
})

describe('sphere preview', () => {
  it('renders deterministic opaque RGBA and encodes to PNG', () => {
    const { width, height, rgba } = renderShaderPreviewSphere(skin)
    expect([width, height, rgba.length]).toEqual([256, 256, 256 * 256 * 4])
    const repeat = renderShaderPreviewSphere(skin)
    expect(rgba.every((v, i) => v === repeat.rgba[i] && (i % 4 !== 3 || v === 255))).toBe(true)
    expect(pngToDataUrl(encodeRgbaToPng(width, height, rgba))).toMatch(/^data:image\/png;base64,/)
  })

  it('changes pixels in the outline, rim, highlight, shadow and glow regions', () => {
    const pixel = (input: ShaderPresetInput, x: number, y: number) => {
      const offset = (y * 128 + x) * 4
      return renderShaderPreviewSphere(input, 128).rgba.slice(offset, offset + 3)
    }
    expect(pixel(skin, 114, 64)).not.toEqual(pixel({ ...skin, outlineEnabled: false }, 114, 64))
    expect(pixel(skin, 112, 64)).not.toEqual(pixel({ ...skin, rimEnabled: false }, 112, 64))
    expect(pixel(metal, 45, 40)).not.toEqual(pixel({ ...metal, matcapEnabled: false }, 45, 40))
    expect(pixel(skin, 64, 64)).not.toEqual(pixel({ ...skin, shadowBorder: 1 }, 64, 64))
    for (const x of [64, 118]) {
      expect(pixel(cyber, x, 64)).not.toEqual(pixel({ ...cyber, emissionEnabled: false }, x, 64))
    }
  })
})
