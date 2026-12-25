import { expect, it } from 'vitest'
import { generateWorldPackFiles, normalizeWorldPackInput, WORLD_PACK_PRESETS, type WorldGimmickKind,
  type WorldPackInput } from '../vrchatWorldPack'

it('normalizes corrupted input, including otherwise valid 1024px standalone textures', () => {
  const bad = { name: null, target: 'bad', gimmick: 'constructor', pbrPattern: 'unknown', textureSize: 1024,
    primaryHex: 'invalid', secondaryHex: '', repeat: Infinity, roughnessBase: NaN, emissionPulseHz: -Infinity,
    synced: 'false' } as unknown as WorldPackInput
  expect(normalizeWorldPackInput(bad)).toMatchObject({ name: 'World', target: 'vrchat-udon', gimmick: 'mirror-toggle',
    pbrPattern: 'cyber-tile', textureSize: 256, repeat: 2, roughnessBase: 0.1, emissionPulseHz: 0, synced: false,
    primaryHex: '#'+'000000' })
  expect(normalizeWorldPackInput({ ...WORLD_PACK_PRESETS[0], repeat: 100, roughnessBase: 2, emissionPulseHz: 20 }))
    .toMatchObject({ repeat: 12, roughnessBase: 0.95, emissionPulseHz: 10 })
})

it.each(WORLD_PACK_PRESETS)('creates a stereo material pack for $name', input => {
  const { stem, binaryFiles, textFiles } = generateWorldPackFiles({ ...input, name: '42 "'+'a'.repeat(80) })
  for (const file of [...binaryFiles,...textFiles]) expect(file.filename.length).toBeLessThanOrEqual(64)
  expect(stem).toMatch(/^XR_42_a+$/)
  expect(binaryFiles.map(f => f.filename)).toEqual(['albedo','normal','roughness'].map(k => stem+'_'+k+'.png'))
  for (const { bytes } of binaryFiles) {
    expect([...bytes.slice(0,8)]).toEqual([137,80,78,71,13,10,26,10])
    const png = new DataView(bytes.buffer, bytes.byteOffset)
    expect([png.getUint32(16),png.getUint32(20)]).toEqual([input.textureSize,input.textureSize])
  }
  const [shader,script,importer,readme] = textFiles
  expect(textFiles.map(f => f.filename)).toEqual([stem+'_Stereo.shader',stem+'_Gimmick.cs',stem+'_Import.cs','README_World_Pack.md'])
  for (const token of ['UNITY_SETUP_INSTANCE_ID','UNITY_VERTEX_OUTPUT_STEREO','UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO',
    'UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX', '#pragma multi_compile_instancing']) expect(shader.content).toContain(token)
  const unity = input.target === 'unity-urp'
  expect(shader.content).toContain(unity ? 'UniversalPipeline' : 'CGPROGRAM')
  expect(shader.content).toContain(unity ? 'Core.hlsl' : 'UnityCG.cginc')
  expect(script.content).toContain(unity ? 'MonoBehaviour' : 'UdonSharpBehaviour')
  for (const token of ['AssetPostprocessor','TextureImporterType.NormalMap','sRGBTexture = false','ASTC_6x6','Android'])
    expect(importer.content).toContain(token)
  expect(readme.content).toContain(unity ? 'Unity 6 URP' : 'VRChat SDK3')
})

const actions: Record<WorldGimmickKind, [string,string]> = {
  'mirror-toggle': ['mirror.SetActive','mirror.SetActive'], 'synced-light': ['lamp.enabled','lamp.enabled'],
  'teleport-portal': ['TeleportTo','SetPositionAndRotation'], 'audio-zone': ['OnPlayerTriggerEnter','OnTriggerEnter'],
  'join-bell': ['OnPlayerJoined','Ring()'],
}
it.each(Object.keys(actions) as WorldGimmickKind[])('wires both interaction paths for %s', gimmick => {
  const input = { ...WORLD_PACK_PRESETS[0], gimmick, synced: true }
  const udon = generateWorldPackFiles(input).textFiles[1].content
  const unity = generateWorldPackFiles({ ...input, target: 'unity-urp' }).textFiles[1].content
  expect(udon).toContain(actions[gimmick][0])
  expect(unity).toContain(actions[gimmick][1])
  expect(unity).toContain('XRSimpleInteractable')
  expect(unity).toContain('selectEntered.AddListener')
  expect(unity).not.toContain('Udon')
  const toggle = gimmick === 'mirror-toggle' || gimmick === 'synced-light'
  for (const token of ['[UdonSynced]', 'Networking.SetOwner', 'RequestSerialization()', 'OnDeserialization'])
    expect(udon.includes(token)).toBe(toggle)
})
