import { expect, it } from 'vitest'
import { buildUnityDeployFiles } from '../unityDirectDeploy'
import { buildUnityMeta, deterministicUnityGuid } from '../unityPackage'

const root = 'Assets/VRForge/Test'
const decoder = new TextDecoder()

it.each(['SetupEditor', 'Import', 'PrefabSetup', 'AvatarOptimizerEditor', 'AtlasSetupEditor'])(
  'places %s scripts and deterministic metadata under Editor', suffix => {
    const entry = { relativePath: 'Tool_' + suffix + '.cs', content: '// 設定' }
    const [script, meta] = buildUnityDeployFiles([entry], root)
    const path = root + '/Editor/' + entry.relativePath
    expect(script.relativePath).toBe(path)
    expect(decoder.decode(script.bytes)).toBe(entry.content)
    expect(meta.relativePath).toBe(path + '.meta')
    expect(decoder.decode(meta.bytes)).toContain('guid: ' + deterministicUnityGuid(path))
    expect(buildUnityDeployFiles([{ ...entry, relativePath: path }], root)).toEqual([script, meta])
  },
)

it('preserves PNG and GLB bytes, texture roles and runtime script placement', () => {
  const png = Uint8Array.of(137, 80, 78, 71, 0, 255)
  const glb = Uint8Array.of(103, 108, 84, 70, 0, 128)
  const files = buildUnityDeployFiles([
    { relativePath: 'n.png', content: png, textureRole: 'normal' },
    { relativePath: 'mesh.glb', content: glb },
    { relativePath: 'World_Gimmick.cs', content: '' },
  ], root)
  expect(files).toHaveLength(6)
  expect(files[0].bytes).toEqual(png)
  expect(files[2].bytes).toEqual(glb)
  const path = root + '/n.png'
  expect(decoder.decode(files[1].bytes)).toBe(buildUnityMeta(deterministicUnityGuid(path), path, 'normal').yaml)
  expect(files[4].relativePath).toBe(root + '/World_Gimmick.cs')
})

it('rejects escaped roots, traversal, case collisions and generated meta collisions', () => {
  const file = (relativePath: string) => ({ relativePath, content: '' })
  expect(() => buildUnityDeployFiles([file('a.txt')], 'Assets/VRForgeX')).toThrow()
  expect(() => buildUnityDeployFiles([file('Assets/Other/A_Import.cs')], root)).toThrow()
  expect(() => buildUnityDeployFiles([file('../a.txt')], root)).toThrow()
  for (const duplicate of ['A.TXT', 'a.txt.meta']) {
    expect(() => buildUnityDeployFiles([file('a.txt'), file(duplicate)], root)).toThrow(/重複/)
  }
})
