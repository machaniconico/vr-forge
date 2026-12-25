import { expect, it } from 'vitest'
import { readGlbJson } from '../glb'
import { PROP_GLB_PRESETS, buildPropMesh, encodePropToGlb, generatePropUnitySetup, projectPropSvgPreview } from '../vrchatPropGlb'

it.each(PROP_GLB_PRESETS)('serializes aligned, indexed geometry for $kind', input => {
  const mesh = buildPropMesh(input)
  const { glb, filename, stats } = encodePropToGlb(input)
  const { metadata, binHeader, header } = readGlbJson(glb)
  const doc = metadata as { bufferViews: { byteOffset: number; byteLength: number }[] }
  expect(filename).toMatch(/\.glb$/)
  expect(stats).toMatchObject({ triangleCount: mesh.indices.length/3, vertexCount: mesh.positions.length/3, byteLength: glb.length })
  expect(stats.questRankNote).toContain('Quest')
  expect(glb.length%4).toBe(0)
  expect(binHeader%4).toBe(0)
  expect(header.getUint32(binHeader+4,true)).toBe(0x004e4942)
  const length = header.getUint32(binHeader,true)
  expect(binHeader+8+length).toBe(glb.length)
  expect(doc).toMatchObject({ asset: {version:'2.0'}, buffers: [{byteLength:length}],
    materials: [{ pbrMetallicRoughness: { metallicFactor: input.metallic, roughnessFactor: input.roughness },
      emissiveFactor: expect.any(Array) }],
    accessors: [{ min: mesh.boundsMin, max: mesh.boundsMax, count: mesh.vertexCount },
      {type:'VEC3'}, {type:'VEC2'}, {componentType:5123, count:mesh.indices.length}] })
  const streams = [mesh.positions,mesh.normals,mesh.uvs,mesh.indices]
  expect(doc.bufferViews).toHaveLength(4)
  doc.bufferViews.forEach(({ byteOffset, byteLength },i) => {
    expect(byteOffset%4).toBe(0)
    const start = binHeader+8+byteOffset
    expect(glb.slice(start,start+byteLength)).toEqual(new Uint8Array(streams[i].buffer))
  })
  expect(mesh.indices).toBeInstanceOf(Uint16Array)
  expect(mesh.indices.every(i => i < mesh.vertexCount)).toBe(true)
  expect(mesh.positions.every(Number.isFinite)).toBe(true)
  expect(mesh.uvs.length).toBe(mesh.vertexCount*2)
  expect(mesh.uvs.every(u => u >= 0 && u <= 1)).toBe(true)
  for (let k = 0; k < 3; k++) {
    const axis = mesh.positions.filter((_,i) => i%3 === k)
    expect(Math.min(...axis)).toBe(mesh.boundsMin[k])
    expect(Math.max(...axis)).toBe(mesh.boundsMax[k])
  }
  for (let i = 0; i < mesh.vertexCount; i++) expect(Math.hypot(...mesh.normals.subarray(i*3,i*3+3))).toBeCloseTo(1,5)
  const faces = projectPropSvgPreview(mesh,32,-19)
  expect(faces.length).toBeGreaterThan(0)
  expect(faces).not.toEqual(projectPropSvgPreview(mesh,0,0))
  expect(faces.every((f,i) => f.shade >= 0 && f.shade <= 1 && Number.isFinite(f.depth) &&
    (!i || faces[i-1].depth <= f.depth) && f.points.split(/[ ,]/).map(Number).every(n => n >= 0 && n <= 256))).toBe(true)
})

it('bounds dimensions, segment counts and material factors', () => {
  const input = { ...PROP_GLB_PRESETS[2], segments: 900, widthM: NaN, heightM: Infinity, depthM: -1,
    roughness: -2, metallic: 2, emissiveStrength: 10 }
  const { metadata } = readGlbJson(encodePropToGlb(input).glb)
  expect(metadata).toMatchObject({ materials: [{ pbrMetallicRoughness: { metallicFactor: 1, roughnessFactor: 0.05 },
    extensions: { KHR_materials_emissive_strength: {emissiveStrength:5} } }] })
  expect(buildPropMesh(input).vertexCount).toBe(buildPropMesh({...input,segments:32}).vertexCount)
  expect(buildPropMesh({...input,segments:NaN}).vertexCount).toBe(buildPropMesh({...input,segments:6}).vertexCount)
})

it.each(PROP_GLB_PRESETS)('escapes editor inputs for $target / $kind', preset => {
  const name = '7"\\\n\u0085\u2028\u2029'+'a'.repeat(100)
  const input = { ...preset, name }
  const { glb, filename, stem } = encodePropToGlb(input)
  expect(readGlbJson(glb).metadata).toMatchObject({nodes:[{name}]})
  const [script,readme] = generatePropUnitySetup(input,'a"b.glb')
  for (const path of [filename,script.filename,readme.filename]) expect(path.length).toBeLessThanOrEqual(64)
  expect(script.filename).toBe(stem+'_PrefabSetup.cs')
  expect(readme.filename).toBe('README_Prop.md')
  expect(script.content).not.toContain(name)
  expect(script.content).toContain('a\\"b.glb')
  expect(script.content).toContain('\\u0085\\u2028\\u2029')
  expect(script.content).toContain('PrefabUtility.SaveAsPrefabAsset')
  expect(script.content).toContain('_EmissionColor')
  expect(script.content.includes('BoxCollider')).toBe(input.target !== 'vrchat-avatar')
  expect(script.content.includes('XRGrabInteractable')).toBe(input.target === 'unity-urp')
  expect(script.content).toContain(input.target === 'unity-urp' ? 'Universal Render Pipeline/Lit' : 'Standard')
})
