import { expect, it } from 'vitest'
import { GENERATOR_IDS, generateCode, type GeneratorId } from '../generators'

const expected: Record<GeneratorId, readonly string[]> = {
  'unity-xri': ['XRGrabInteractable', 'FixedUpdate', 'ForgeComfortVignette'],
  'unity-editor-bridge': ['UnityStats.drawCalls', 'SkinnedMeshRenderer', 'singlePass', 'msaaSamples', 'schemaVersion'],
  'unity-udonsharp': ['NetworkCallable', 'Networking.IsOwner', 'RequestSerialization', 'OnDeserialization'],
  'urp-vr-shader': ['UniversalPipeline', 'UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO', 'UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX'],
  'openxr-cpp': ['xrCreateInstance', 'xrCreateSession', 'xrWaitFrame', 'xrBeginFrame', 'xrEndFrame', 'interactionProfile'],
  'blender-bridge': ['non-uniform scale', 'negative scale', 'unapplied', 'Armature', '100x', 'UV2', 'triangles', 'polygons', 'materials'],
  'unreal-vr-bridge': ['DefaultEngine.ini', 'r.ForwardShading=True', 'vr.MobileMultiView=True', 'vr.InstancedStereo=True', 'r.MSAACount=4'],
  'vrchat-osc': ['/avatar/parameters/ForgeToggle', 'node:dgram', 'import socket', ',T'],
}

it.each(GENERATOR_IDS)('generates complete named files for %s without forbidden punctuation', (id) => {
  const files = generateCode(id)
  expect(files.length).toBeGreaterThan(0)
  expect(new Set(files.map(({ filename }) => filename)).size).toBe(files.length)
  const sources = files.map(({ content }) => content).join('\n')
  for (const marker of expected[id]) expect(sources).toContain(marker)
  expect(sources).not.toMatch(/[\u2014\u2015]/u)
  for (const item of files.filter((file) => file.language === 'json')) expect(() => JSON.parse(item.content)).not.toThrow()
})

it('selects variants and validates OSC interpolation inputs', () => {
  expect(generateCode('unity-xri', { xriVariant: 'grab' }).map((file) => file.filename)).toEqual(['ForgeGrab.cs'])
  expect(generateCode('unreal-vr-bridge', { unrealTarget: 'quest' })[1].content).toContain('vr.MobileMultiView=True')
  expect(generateCode('unreal-vr-bridge', { unrealTarget: 'pcvr' })[1].content).toContain('vr.MobileMultiView=False')
  const files = generateCode('vrchat-osc', { oscParameter: 'AvatarSwitch', oscPort: 9321 })
  expect(files.map(({ content }) => content).join('\n')).toContain('9321')
  expect(JSON.parse(files[0].content).parameters[0].input.address).toBe('/avatar/parameters/AvatarSwitch')
  expect(() => generateCode('vrchat-osc', { oscParameter: 'bad"/name' })).toThrow(RangeError)
})
