import { describe, expect, it } from 'vitest'
import { quoteCSharp } from '../csharp'
import { encodePropToGlb, PROP_GLB_PRESETS } from '../vrchatPropGlb'
import { AVATAR_RANK_PRESETS, analyzeAvatarGlb, evaluateAvatarRank, generateAvatarOptimizerBundle } from '../vrchatAvatarOptimizer'

const [heavy, pc, mobile, excellent] = AVATAR_RANK_PRESETS
describe('avatar performance budgets', () => {
  it.each([
    [heavy, 'Very Poor', 'Very Poor', false],
    [pc, 'Good', 'Very Poor', true],
    [mobile, 'Good', 'Medium', true],
    [excellent, 'Excellent', 'Excellent', true],
  ] as const)('grades $avatarName', (input, pcRank, questRank, targetMet) => {
    const report = evaluateAvatarRank(input)
    expect(report).toMatchObject({ pcRank, questRank, targetMet })
    expect(report.metrics).toHaveLength(11)
    expect(report.reductionPlan.length === 0).toBe(targetMet)
  })

  it('checks both sides of every inclusive target, including repeated caps', () => {
    for (const targetPlatform of ['pc', 'quest'] as const) {
      for (const targetRank of ['Excellent', 'Good', 'Medium', 'Poor'] as const) {
        const input = { ...excellent, targetPlatform, targetRank }
        for (const { metric, targetLimit } of evaluateAvatarRank(input).metrics) {
          expect(evaluateAvatarRank({ ...input, [metric]: targetLimit }).targetMet).toBe(true)
          expect(evaluateAvatarRank({ ...input, [metric]: targetLimit + 1 }).reductionPlan)
            .toMatchObject([{ metric, delta: 1 }])
        }
      }
    }
  })

  it('applies zero PhysBone and hard download and polygon limits', () => {
    expect(evaluateAvatarRank({ ...excellent, physBoneComponents: 1 }).questRank).toBe('Good')
    expect(evaluateAvatarRank({ ...excellent, downloadSizeMiB: 10 }).questRank).toBe('Excellent')
    expect(evaluateAvatarRank({ ...excellent, downloadSizeMiB: 10.01 })).toMatchObject({
      questRank: 'Very Poor', questBottlenecks: ['downloadSizeMiB'], reductionPlan: [{ delta: expect.closeTo(0.01, 12) }],
    })
    expect(evaluateAvatarRank({ ...pc, polygons: 70000 }).pcRank).toBe('Good')
    expect(evaluateAvatarRank({ ...pc, polygons: 70001 }).pcRank).toBe('Very Poor')
  })

  it('prioritizes removal then relative excess and sanitizes bad values', () => {
    const report = evaluateAvatarRank({ ...excellent, polygons: 9000, materialSlots: 3, physBoneTransforms: 1,
      bones: -1, basicMeshes: NaN, textureMemoryMiB: Infinity })
    expect(report.input).toMatchObject({ bones: 0, basicMeshes: 0, textureMemoryMiB: 0 })
    expect(report.reductionPlan.map(s => s.metric)).toEqual(['physBoneTransforms', 'materialSlots', 'polygons'])
    expect(report.reductionPlan[1].ratio).toBe(2)
    expect(JSON.parse(JSON.stringify(report))).toEqual(report)
  })
})

function glb(model: object, bin = new Uint8Array()) {
  const json = new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, ...model }))
  const length = Math.ceil(json.length / 4) * 4
  const bytes = new Uint8Array(28 + length + Math.ceil(bin.length / 4) * 4)
  const view = new DataView(bytes.buffer)
  const write = (offset: number, n: number) => view.setUint32(offset, n, true)
  bytes.set(new TextEncoder().encode('glTF'))
  write(4, 2)
  write(8, bytes.length)
  write(12, length)
  bytes.set(new TextEncoder().encode('JSON'), 16)
  bytes.fill(32, 20, 20 + length)
  bytes.set(json, 20)
  write(20 + length, bytes.length - 28 - length)
  bytes.set(new TextEncoder().encode('BIN'), 24 + length)
  bytes.set(bin, 28 + length)
  return bytes
}

describe('GLB metadata', () => {
  it('reads a generated prop and preserves the selected target', () => {
    const { glb, stats } = encodePropToGlb(PROP_GLB_PRESETS[0])
    expect(analyzeAvatarGlb(glb, 'Item.GLB', mobile)).toMatchObject({
      avatarName: 'Item', polygons: stats.triangleCount, basicMeshes: 1, skinnedMeshes: 0,
      targetPlatform: 'quest', targetRank: 'Medium', downloadSizeMiB: glb.length / 1048576,
    })
  })

  it('counts instances, primitive modes, shared joints and VRM 1.0 collider references', () => {
    const bytes = glb({
      nodes: [{ mesh: 0, skin: 0 }, { mesh: 0 }, {}], skins: [{ joints: [1,2] }, { joints: [2] }],
      meshes: [{ primitives: [{ indices: 0, attributes: { POSITION: 1 } }, { mode: 5, attributes: { POSITION: 1 } },
        { mode: 6, indices: 1 }, { mode: 1, indices: 0 }] }, { primitives: [{ indices: 0 }] }],
      accessors: [{ count: 9 }, { count: 4 }],
      extensions: { VRMC_vrm: { meta: { name: '新' } }, VRMC_springBone: {
        springs: [{ joints: [{}, {}], colliderGroups: [0] }, { joints: [{}], colliderGroups: [] }],
        colliders: [{}, {}, {}], colliderGroups: [{ colliders: [0, 1] }],
      } },
    })
    expect(analyzeAvatarGlb(bytes)).toMatchObject({ avatarName: '新', polygons: 14, basicMeshes: 1, skinnedMeshes: 1,
      materialSlots: 8, bones: 2, physBoneComponents: 2, physBoneTransforms: 3, physBoneColliders: 3, physBoneCollisionChecks: 4 })
  })

  it('multiplies ten spring joints by five referenced colliders', () => {
    const spring = { joints: Array(10).fill({}), colliderGroups: [0] }
    const bytes = glb({ extensions: { VRMC_springBone: {
      springs: [spring], colliders: Array(5).fill({}), colliderGroups: [{ colliders: [0, 1, 2, 3, 4] }],
    } } })
    expect(analyzeAvatarGlb(bytes).physBoneCollisionChecks).toBe(50)
  })

  it('counts no checks for absent or empty group references', () => {
    const bytes = glb({ extensions: { VRMC_springBone: {
      springs: [{ joints: [{}] }, { joints: [{}], colliderGroups: [] }],
      colliders: [{}], colliderGroups: [{ colliders: [0] }],
    } } })
    expect(analyzeAvatarGlb(bytes)).toMatchObject({ physBoneColliders: 1, physBoneCollisionChecks: 0 })
  })

  it('visits overlapping roots and cycles once per VRM 0.x group', () => {
    const nodes = [{ children: [1] }, { children: [2] }, { children: [0] }]
    const analyze = (boneGroups: object[]) => analyzeAvatarGlb(glb({
      nodes, extensions: { VRM: { secondaryAnimation: {
        boneGroups, colliderGroups: [{ colliders: [{}] }, { colliders: [{}, {}] }],
      } } },
    }))
    const group = { bones: [0, 1], colliderGroups: [0] }
    expect(analyze([group]).physBoneTransforms).toBe(3)
    expect(analyze([group, { bones: [2], colliderGroups: [1] }, { bones: [0] }]))
      .toMatchObject({ physBoneTransforms: 9, physBoneCollisionChecks: 9 })
  })

  it('grades the exact download size even when the display rounds to 10.00 MiB', () => {
    const bytes = glb({}, new Uint8Array(10_489_000 - glb({}).length))
    const input = analyzeAvatarGlb(bytes, undefined, mobile)
    expect(input.downloadSizeMiB).toBe(10_489_000 / 1048576)
    expect(input.downloadSizeMiB).toBeGreaterThan(10)
    expect(evaluateAvatarRank(input)).toMatchObject({ questRank: 'Very Poor', targetMet: false })
    const [, md, json] = generateAvatarOptimizerBundle(input)
    expect(md.content).toContain('| 10.00 | 10.00 | Excellent | Very Poor |')
    expect(JSON.parse(json.content).input.downloadSizeMiB).toBe(input.downloadSizeMiB)
  })

  it('handles unreferenced meshes and VRM 0.x groups', () => {
    expect(analyzeAvatarGlb(glb({
      nodes: [{ children: [1] }, { children: [2] }, {}],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], materials: [{}, {}], accessors: [{ count: 6 }],
      extensions: { VRM: { meta: { title: '旧' }, secondaryAnimation: {
        boneGroups: [{ bones: [0], colliderGroups: [0] }], colliderGroups: [{ colliders: [{}, {}] }],
      } } },
    }))).toMatchObject({ avatarName: '旧', polygons: 2, basicMeshes: 1, materialSlots: 2,
      physBoneComponents: 1, physBoneTransforms: 3, physBoneColliders: 2, physBoneCollisionChecks: 6 })
  })

  it('reads bounded PNG and baseline/progressive JPEG views at nonzero offsets', () => {
    const bin = new Uint8Array(60)
    bin.set([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82], 4)
    new DataView(bin.buffer).setUint32(20, 1024)
    new DataView(bin.buffer).setUint32(24, 1024)
    for (const [offset, marker] of [[28,192], [44,194]]) bin.set([255,216,255,224,0,2,255,marker,0,7,8,2,0,4,0], offset)
    const bytes = glb({ images: [0,1,2,3,0].map(bufferView => ({ bufferView })),
      bufferViews: [4,28,44,60].map((byteOffset, i) => ({ byteOffset, byteLength: i ? 16 : 24 })) }, bin)
    const bc7 = 256 * 256 + 2 * 256 * 128
    const astc = 171 * 171 + 2 * 171 * 86
    expect(analyzeAvatarGlb(bytes).textureMemoryMiB).toBe(bc7 * 16 * (4 / 3) / 1048576)
    expect(analyzeAvatarGlb(bytes, undefined, mobile).textureMemoryMiB).toBe(astc * 16 * (4 / 3) / 1048576)
    expect(analyzeAvatarGlb(glb({ images: [{ uri: 'a.png' }] }))).toMatchObject({ avatarName: 'ImportedAvatar', textureMemoryMiB: 0 })
  })

  it.each([
    { meshes: null, images: [null], nodes: {}, skins: {} },
    { meshes: {}, images: {}, nodes: [null], skins: [null, { joints: {} }] },
    { meshes: [null, { primitives: {} }, { primitives: [null] }], nodes: [null, { mesh: 2 }] },
  ])('ignores malformed collections and null entries %#', model => {
    expect(analyzeAvatarGlb(glb(model))).toMatchObject({ polygons: 0, materialSlots: 0, bones: 0, textureMemoryMiB: 0 })
  })

  it('ignores truncated PNG and JPEG headers within their buffer views', () => {
    const bin = new Uint8Array([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82, 255,216,255,192,0,7,8, 255,216,255,255,255,255])
    const bufferViews = [{ byteLength: 16 }, { byteOffset: 16, byteLength: 7 }, { byteOffset: 23, byteLength: 6 }]
    const images = bufferViews.map((_, bufferView) => ({ bufferView }))
    expect(analyzeAvatarGlb(glb({ images, bufferViews }, bin)).textureMemoryMiB).toBe(0)
  })

  it('rejects invalid GLB headers', () => {
    expect(() => analyzeAvatarGlb(new Uint8Array(40))).toThrow(/GLB/)
  })
})

it('exports escaped C#, Japanese Markdown and a round-trippable report with stable stems', () => {
  const input = { ...heavy, avatarName: '123"帽子\n\\眼鏡\u2028' + 'a'.repeat(60) }
  const [cs, md, json] = generateAvatarOptimizerBundle(input)
  const stem = cs.filename.split('_AvatarOptimizerEditor.cs')[0]
  expect(stem).toMatch(/^[A-Za-z_][A-Za-z0-9_]{0,46}$/)
  expect(cs.content).toContain('public static class ' + cs.filename.slice(0, -3))
  expect(cs.content).toContain(quoteCSharp(input.avatarName))
  expect(cs.content).toContain('Tools/VR Forge/Avatar Optimizer/' + stem)
  expect(cs.content).toContain('TextureImporterFormat.ASTC_6x6')
  expect(md.content).toContain('| PC | Quest |')
  expect(md.content).toContain('- [ ]')
  expect(JSON.parse(json.content)).toEqual(evaluateAvatarRank(input))
  const name = (avatarName: string) => generateAvatarOptimizerBundle({ ...input, avatarName })[0].filename
  expect(name('帽子')).not.toBe(name('眼鏡'))
})

it('caps 20 Quest Medium textures at 1024 using the generated C# budget and ASTC block area', () => {
  const [cs] = generateAvatarOptimizerBundle(mobile)
  const budget = Number(cs.content.match(/const int budget = (\d+);/)?.[1])
  const area = Number(cs.content.match(/const double bytesPerPixel = \(16\.0 \/ (\d+)\.0\) \* \(4\.0 \/ 3\.0\);/)?.[1])
  expect(budget).toBe(25)
  expect(area).toBe(36)
  expect(cs.content).toContain('while (cap > 32 && cap * (double)cap * textures.Count * bytesPerPixel > budget * 1048576.0)')
  expect(cs.content).toContain('cap /= 2;')
  let cap = Number(cs.content.match(/int cap = (\d+);/)?.[1])
  while (cap > 32 && cap * cap * 20 * (16 / area) * (4 / 3) > budget * 1048576) cap /= 2
  expect(cap).toBe(1024)
  expect(generateAvatarOptimizerBundle(pc)[0].content).toContain('(16.0 / 16.0) * (4.0 / 3.0)')
})
