import { quoteCSharp } from './csharp'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'
import { clamp } from './spatialMath'
import { parseHexColor, rgbHex } from './vrchatTextures'

export type PropKind = 'neon-sign' | 'stage-light' | 'particle-ring' | 'accessory-halo' | 'pedestal-display'
export type PropTarget = 'vrchat-avatar' | 'vrchat-world' | 'unity-urp'
export interface PropGlbInput {
  name: string
  kind: PropKind
  target: PropTarget
  widthM: number
  heightM: number
  depthM: number
  segments: number
  baseHex: string
  emissiveHex: string
  emissiveStrength: number
  metallic: number
  roughness: number
}

export const PROP_GLB_PRESETS: PropGlbInput[] = [
  { name: 'Bolt Sign', kind: 'neon-sign', target: 'vrchat-world', widthM: 1.2, heightM: 0.8, depthM: 0.08,
    segments: 24, baseHex: rgbHex(0x182637), emissiveHex: rgbHex(0x31eeff), emissiveStrength: 3, metallic: 0.4, roughness: 0.3 },
  { name: 'Spotlight', kind: 'stage-light', target: 'unity-urp', widthM: 0.4, heightM: 0.5, depthM: 0.52,
    segments: 20, baseHex: rgbHex(0x43505f), emissiveHex: rgbHex(0xffde94), emissiveStrength: 4, metallic: 0.8, roughness: 0.25 },
  { name: 'Orbit', kind: 'particle-ring', target: 'vrchat-world', widthM: 2, heightM: 2, depthM: 0.12,
    segments: 24, baseHex: rgbHex(0x7046b8), emissiveHex: rgbHex(0xff89ed), emissiveStrength: 2, metallic: 0.2, roughness: 0.4 },
  { name: 'Sun Halo', kind: 'accessory-halo', target: 'vrchat-avatar', widthM: 0.28, heightM: 0.025, depthM: 0.28,
    segments: 32, baseHex: rgbHex(0xdb8f21), emissiveHex: rgbHex(0xffe77e), emissiveStrength: 1.4, metallic: 0.9, roughness: 0.2 },
  { name: 'Exhibit', kind: 'pedestal-display', target: 'unity-urp', widthM: 0.8, heightM: 1, depthM: 0.8,
    segments: 16, baseHex: rgbHex(0x434958), emissiveHex: rgbHex(0x47ffa3), emissiveStrength: 1, metallic: 0.6, roughness: 0.35 },
]

type Vec = [number, number, number]
const bounded = (n: number, lo: number, hi: number) => Number.isFinite(n) ? clamp(n, lo, hi) : lo
const stemFor = (name: string) => safeName(name).slice(0, 64 - '_PrefabSetup.cs'.length)
function normalize(input: PropGlbInput): PropGlbInput {
  return {
    ...input, name: typeof input.name === 'string' ? input.name : 'Prop',
    kind: PROP_GLB_PRESETS.some(p => p.kind === input.kind) ? input.kind : 'neon-sign',
    target: input.target === 'unity-urp' || input.target === 'vrchat-avatar' ? input.target : 'vrchat-world',
    widthM: bounded(input.widthM, 0.001, 100), heightM: bounded(input.heightM, 0.001, 100),
    depthM: bounded(input.depthM, 0.001, 100), segments: Math.round(bounded(input.segments, 6, 32)),
    metallic: bounded(input.metallic, 0, 1), roughness: bounded(input.roughness, 0.05, 1),
    emissiveStrength: bounded(input.emissiveStrength, 0, 5),
  }
}

const sub = (a: Vec, b: Vec): Vec => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
function normal(a: Vec, b: Vec, c: Vec): Vec {
  const [x,y,z] = sub(b,a), [u,v,w] = sub(c,a)
  const nx = y*w-z*v, ny = z*u-x*w, nz = x*v-y*u
  const length = Math.hypot(nx,ny,nz)
  return [nx/length, ny/length, nz/length]
}

export function buildPropMesh(input: PropGlbInput) {
  const t = normalize(input)
  const faces: Vec[][] = []
  // Extrude counterclockwise XY polygons along Z, optionally rotating onto the ground plane.
  function prism(outline: [number, number][], back: number, front: number, horizontal = false, openEnds = false) {
    const layer = (z: number) => outline.map(([x,y]): Vec => horizontal ? [x,z,-y] : [x,y,z])
    const a = layer(back), b = layer(front)
    faces.push([...a].reverse(), b)
    for (let i = 0; i < outline.length; i++) {
      // Joined annular sectors share their radial edges.
      if (openEnds && i%2 === 0) continue
      const j = (i+1) % outline.length
      faces.push([a[i],a[j],b[j],b[i]])
    }
  }
  function box(x: number, y: number, w: number, h: number, back: number, front: number) {
    prism([[x-w,y-h],[x+w,y-h],[x+w,y+h],[x-w,y+h]], back, front)
  }
  function polar(i: number, r: number): [number, number] {
    const angle = (i % t.segments) * 2 * Math.PI / t.segments
    return [r*Math.cos(angle), r*Math.sin(angle)]
  }
  function cylinder(radius: number, bottom: number, top: number, horizontal = false, offset = 0) {
    prism(Array.from({length:t.segments}, (_,i) => {
      const [x,y] = polar(i,radius)
      return [x,y+offset]
    }), bottom, top, horizontal)
  }
  switch (t.kind) {
    case 'neon-sign':
      box(0,0,1,1,-1,0)
      box(0,0.87,0.92,0.037,0,0.5)
      box(0,-0.87,0.92,0.037,0,0.5)
      box(-0.88,0,0.04,0.83,0,0.5)
      box(0.88,0,0.04,0.83,0,0.5)
      prism([[-0.39,0.1],[0.08,0.1],[0.42,0.69],[0.05,0.69]],0,1)
      prism([[-0.32,-0.72],[0.39,0.1],[-0.39,0.1]],0,1)
      break
    case 'stage-light':
      cylinder(0.74,-1,0.72,false,0.26)
      cylinder(0.8,0.72,0.92,false,0.26)
      cylinder(0.66,0.92,1,false,0.26)
      for (const x of [-0.86,0.86]) box(x,-0.29,0.14,0.61,-0.24,0.24)
      box(0,-0.95,1,0.08,-0.38,0.38)
      break
    case 'particle-ring':
    case 'accessory-halo': {
      const halo = t.kind === 'accessory-halo'
      for (let i = 0; i < t.segments; i++) {
        const end = i + (halo ? 1 : 0.68)
        const r = halo ? 0.86 : i%2 ? 0.71 : 0.53
        prism([polar(i,r),polar(i,1),polar(end,1),polar(end,r)], -1, 1, halo, halo)
      }
      break
    }
    case 'pedestal-display':
      cylinder(1,-1,-0.82,true)
      cylinder(0.72,-0.82,0.61,true)
      cylinder(0.9,0.61,0.71,true)
      cylinder(1,0.71,0.94,true)
      cylinder(0.85,0.94,1,true)
      break
  }

  // Fit even non-cardinal segment counts to the requested dimensions before computing normals.
  const vertices = faces.flat()
  const axes = [0,1,2] as const
  const low = axes.map(k => Math.min(...vertices.map(p => p[k])))
  const high = axes.map(k => Math.max(...vertices.map(p => p[k])))
  const size = [t.widthM,t.heightM,t.depthM]
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = []
  for (const face of faces) {
    const start = positions.length / 3
    const points = face.map(p => axes.map(k =>
      Math.fround(((p[k]-low[k])/(high[k]-low[k])-0.5)*size[k])) as Vec)
    const n = normal(points[0],points[1],points[2])
    const [u,v] = [...axes].sort((a,b) => Math.abs(n[a])-Math.abs(n[b]))
    for (const p of points) {
      positions.push(...p)
      normals.push(...n)
      uvs.push(clamp(p[u]/size[u]+0.5,0,1),clamp(p[v]/size[v]+0.5,0,1))
    }
    for (let i = 2; i < face.length; i++) indices.push(start,start+i-1,start+i)
  }
  return {
    positions: new Float32Array(positions), normals: new Float32Array(normals),
    uvs: new Float32Array(uvs), indices: new Uint16Array(indices),
    boundsMin: size.map(s => Math.fround(-s/2)) as Vec, boundsMax: size.map(s => Math.fround(s/2)) as Vec,
    vertexCount: positions.length/3, triangleCount: indices.length/3,
  }
}

type PropMesh = ReturnType<typeof buildPropMesh>
const align = (length: number) => (length+3) & ~3
const linear = (hex: string) => parseHexColor(hex).map(byte => {
  const c = byte/255
  return c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4
})

export function encodePropToGlb(input: PropGlbInput) {
  const t = normalize(input), stem = stemFor(t.name)
  const mesh = buildPropMesh(t)
  const { vertexCount, triangleCount } = mesh
  const streams = [mesh.positions, mesh.normals, mesh.uvs, mesh.indices]
  let length = 0
  const bufferViews = streams.map(stream => {
    const byteOffset = length
    length += align(stream.byteLength)
    return { buffer: 0, byteOffset, byteLength: stream.byteLength, target: stream === mesh.indices ? 34963 : 34962 }
  })
  const hdr = t.emissiveStrength > 1
  const metadata = {
    asset: { version: '2.0', generator: 'VR Forge' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ name: t.name, mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0, mode: 4 }] }],
    extensionsUsed: hdr ? ['KHR_materials_emissive_strength'] : undefined,
    materials: [{
      name: stem, pbrMetallicRoughness: { baseColorFactor: [...linear(t.baseHex),1],
        metallicFactor: t.metallic, roughnessFactor: t.roughness },
      emissiveFactor: linear(t.emissiveHex).map(c => c * Math.min(1,t.emissiveStrength)),
      extensions: hdr ? { KHR_materials_emissive_strength: { emissiveStrength: t.emissiveStrength } } : undefined,
    }],
    buffers: [{ byteLength: length }], bufferViews,
    accessors: [
      { bufferView: 0, componentType: 5126, count: vertexCount, type: 'VEC3', min: mesh.boundsMin, max: mesh.boundsMax },
      { bufferView: 1, componentType: 5126, count: vertexCount, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: vertexCount, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: mesh.indices.length, type: 'SCALAR', min: [0], max: [vertexCount-1] },
    ],
  }
  const json = new TextEncoder().encode(JSON.stringify(metadata))
  const bin = 20 + align(json.length)
  const glb = new Uint8Array(bin+8+length)
  const view = new DataView(glb.buffer)
  const word = (offset: number, n: number) => view.setUint32(offset,n,true)
  word(0,0x46546c67)
  word(4,2)
  word(8,glb.length)
  word(12,bin-20)
  word(16,0x4e4f534a)
  glb.set(json,20)
  glb.fill(32,20+json.length,bin)
  word(bin,length)
  word(bin+4,0x004e4942)
  streams.forEach((stream,i) => {
    const offset = bin+8+bufferViews[i].byteOffset
    stream.forEach((n,j) => {
      if (stream instanceof Uint16Array) view.setUint16(offset+2*j,n,true)
      else view.setFloat32(offset+4*j,n,true)
    })
  })
  return { stem, filename: stem+'.glb', glb, stats: { triangleCount, vertexCount, byteLength: glb.length,
    questRankNote: `Quest: ${triangleCount} 三角形。シーンまたはアバター全体の負荷を SDK と実機で確認してください。` } }
}

// Orthographic projection into a 256 x 256 viewBox, sorted back to front.
export function projectPropSvgPreview(mesh: PropMesh, yawDeg: number, pitchDeg: number) {
  const radians = (degrees: number) => Number.isFinite(degrees) ? degrees%360 * Math.PI/180 : 0
  const yaw = radians(yawDeg), pitch = radians(pitchDeg)
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  const scale = 232/Math.hypot(...sub(mesh.boundsMax,mesh.boundsMin))
  const vertices = Array.from({length:mesh.vertexCount}, (_,i): Vec => {
    const [x,y,z] = mesh.positions.subarray(i*3,i*3+3)
    const depth = cy*z-sy*x
    return [cy*x+sy*z, cp*y-sp*depth, sp*y+cp*depth]
  })
  const faces = []
  for (let i = 0; i < mesh.indices.length; i+=3) {
    const [a,b,c] = Array.from(mesh.indices.subarray(i,i+3), index => vertices[index])
    const [x,y,z] = normal(a,b,c)
    if (z <= 1e-7) continue
    const points = [a,b,c].map(([u,v]) => `${(128+u*scale).toFixed(3)},${(128-v*scale).toFixed(3)}`).join(' ')
    faces.push({ points, depth: (a[2]+b[2]+c[2])/3, shade: 0.25+0.75*Math.max(0,-0.36*x+0.48*y+0.8*z) })
  }
  return faces.sort((a,b) => a.depth-b.depth)
}

export function generatePropUnitySetup(input: PropGlbInput, glbFilename: string): GeneratedFile[] {
  const t = normalize(input), stem = stemFor(t.name)
  const urp = t.target === 'unity-urp', avatar = t.target === 'vrchat-avatar'
  const color = (hex: string) => 'new Color(' + parseHexColor(hex).map(c => (c/255).toFixed(6)+'f').join(', ') + ', 1f)'
  const menu = 'Tools/VR Forge/' + stem
  const script = `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class ${stem}_PrefabSetup
{
    [MenuItem("${menu}/Create Prefab")]
    private static void Create() { Build(false); }
${avatar ? '' : `
    [MenuItem("${menu}/Create With ${urp ? 'XR Grab' : 'Collider'}")]
    private static void CreateInteractive() { Build(true); }
`}
    private static void Build(bool interactive)
    {
        var path = AssetDatabase.GetAssetPath(Selection.activeObject);
        if (System.IO.Path.GetFileName(path) != ${quoteCSharp(glbFilename)})
        {
            Debug.LogError("Project で対象の GLB を選択してください。");
            return;
        }
        var model = AssetDatabase.LoadAssetAtPath<GameObject>(path);
        var shader = Shader.Find("${urp ? 'Universal Render Pipeline/Lit' : 'Standard'}");
        if (model == null || shader == null)
        {
            Debug.LogError("GLB インポーターとレンダーパイプラインを確認してください。");
            return;
        }${urp ? `
        var grab = System.Type.GetType("UnityEngine.XR.Interaction.Toolkit.Interactables.XRGrabInteractable, Unity.XR.Interaction.Toolkit");
        if (interactive && grab == null)
        {
            Debug.LogError("XR Interaction Toolkit 3.x を導入してください。");
            return;
        }` : ''}
        var root = Object.Instantiate(model);
        try
        {
            root.name = ${quoteCSharp(t.name)};
            var mat = new Material(shader);
            mat.SetColor("${urp ? '_BaseColor' : '_Color'}", ${color(t.baseHex)});
            mat.SetFloat("_Metallic", ${t.metallic}f);
            mat.SetFloat("${urp ? '_Smoothness' : '_Glossiness'}", ${1-t.roughness}f);
            mat.SetColor("_EmissionColor", ${color(t.emissiveHex)} * ${t.emissiveStrength}f);
            mat.${t.emissiveStrength > 0 ? 'Enable' : 'Disable'}Keyword("_EMISSION");
            AssetDatabase.CreateAsset(mat, AssetDatabase.GenerateUniqueAssetPath("Assets/${stem}.mat"));
            foreach (var renderer in root.GetComponentsInChildren<Renderer>(true))
                renderer.sharedMaterial = mat;${avatar ? '' : `
            if (interactive)
            {
                var box = root.AddComponent<BoxCollider>();
                box.center = Vector3.zero;
                box.size = new Vector3(${t.widthM}f, ${t.heightM}f, ${t.depthM}f);${urp ? `
                root.AddComponent<Rigidbody>();
                root.AddComponent(grab);` : ''}
            }`}
            var output = AssetDatabase.GenerateUniqueAssetPath("Assets/${stem}.prefab");
            Selection.activeObject = PrefabUtility.SaveAsPrefabAsset(root, output);
            AssetDatabase.SaveAssets();
        }
        finally { Object.DestroyImmediate(root); }
    }
}
#endif
`
  const readme = `# ${stem} / ${urp ? 'Unity 6 URP' : avatar ? 'VRChat Avatar' : 'VRChat World'}

1. ${urp ? 'Unity 6 URP' : 'VCC の Built-in'} プロジェクトに glTFast などの GLB インポーターを導入し、GLB を Assets に読み込みます。
2. ${stem}_PrefabSetup.cs を Assets/Editor に入れます。Project で GLB を選択して ${menu}/Create Prefab を実行します。
3. Assets に作成されたマテリアルと Prefab のサイズ、発光を確認します。${avatar
    ? 'Prefab をアバターの Head などのボーンの子に配置します。Quest 用には対応するモバイルシェーダーに変更して SDK で確認します。'
    : urp ? '掴めるようにするには XR Interaction Toolkit 3.x を導入して Create With XR Grab を選びます。'
      : '当たり判定が必要な場合は Create With Collider を選びます。'}
`
  return [
    { filename: stem + '_PrefabSetup.cs', language: 'csharp', content: script },
    { filename: 'README_Prop.md', language: 'markdown', content: readme },
  ]
}
