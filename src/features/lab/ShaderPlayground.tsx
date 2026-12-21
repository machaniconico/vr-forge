import { useEffect, useState } from 'react'
import * as T from 'three'
import { fail, toast } from '@/components/ui/common'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { parseGlslErrors, shaderPresets } from '@/core/shaderPresets'
import { errorMessage } from '@/core/display'
import { stage, type LabScene, type LabSceneController } from './scenes/types'

const shapes = {
  球体: () => new T.SphereGeometry(1, 64, 48),
  トーラスノット: () => new T.TorusKnotGeometry(0.65, 0.22, 192, 32),
  平面: () => new T.PlaneGeometry(2.6, 1.5),
}
type Shape = keyof typeof shapes
type Program = typeof shaderPresets[number]

function material({ vertex, fragment, uniforms, id }: Program) {
  const additive = id === 'rim-overdraw'
  return new T.ShaderMaterial({
    vertexShader: '#line 1\n' + vertex, fragmentShader: '#line 1\n' + fragment,
    uniforms: Object.fromEntries(Object.entries(uniforms).map(([key, value]) => [key, { value }])),
    side: T.DoubleSide, transparent: additive, depthWrite: !additive,
    blending: additive ? T.AdditiveBlending : T.NormalBlending,
  })
}

export const shaderScene: LabScene = {
  id: 'shader', name: 'VR シェーダー', controls: () => [],
  create() {
    const scene = stage(-1.35)
    const mesh = new T.Mesh<T.BufferGeometry, T.ShaderMaterial>(shapes.平面(), material(shaderPresets[0]))
    mesh.name = 'shader-preview'
    mesh.userData.shape = '平面'
    mesh.userData.offset = 0
    scene.add(mesh)
    let elapsed = 0
    return {
      scene, eye: new T.Vector3(0, 0, 3.8), target: new T.Vector3(), readings: [],
      continuous: () => true,
      frame(dt) {
        elapsed += dt
        mesh.rotation.y = mesh.geometry instanceof T.PlaneGeometry ? Math.sin(elapsed) * 0.25 : elapsed * 0.35
        mesh.material.uniforms.uTime.value = elapsed + mesh.userData.offset
      },
    }
  },
}

interface Runtime {
  current: LabSceneController
  renderer: T.WebGLRenderer
  camera: T.PerspectiveCamera
  invalidate: () => void
}

function shaderLog(stage: string, log: string | null) {
  if (!log?.trim()) return ''
  const errors = parseGlslErrors(log)
  return stage + ' ' + (errors.length ? errors.map(e => e.line + ' 行目 ' + e.message).join('\n') : log)
}

export function ShaderPlayground({ runtime }: { runtime: Runtime | null }) {
  const [program, setProgram] = useState(shaderPresets[0])
  const [shape, setShape] = useState<Shape>('平面')
  const [source, select] = useState<'vertex' | 'fragment'>('fragment')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(true)
  const mesh = runtime?.current.scene.getObjectByName('shader-preview') as T.Mesh<T.BufferGeometry, T.ShaderMaterial> | undefined
  useEffect(() => {
    if (!mesh || !runtime) return
    if (mesh.userData.shape === shape) return
    mesh.userData.shape = shape
    mesh.geometry.dispose()
    mesh.geometry = shapes[shape]()
    runtime.invalidate()
  }, [runtime, mesh, shape])
  useEffect(() => {
    if (!runtime || !mesh) return
    mesh.userData.offset = program.uniforms.uTime
    for (const [key, value] of Object.entries(program.uniforms)) mesh.material.uniforms[key].value = value
    runtime.invalidate()
  }, [runtime, mesh, program.uniforms])
  useEffect(() => {
    if (!runtime || !mesh) return
    setPending(true)
    const timer = window.setTimeout(() => {
      const { renderer, camera, current } = runtime
      const previous = mesh.material
      const candidate = material(program)
      candidate.uniforms = previous.uniforms
      const original = renderer.debug.onShaderError
      let problem = ''
      renderer.debug.onShaderError = (gl, linked, vertex, fragment) => {
        problem = [shaderLog('Vertex', gl.getShaderInfoLog(vertex)), shaderLog('Fragment', gl.getShaderInfoLog(fragment))]
          .filter(Boolean).join('\n') || gl.getProgramInfoLog(linked) || 'リンクに失敗しました。'
      }
      try {
        mesh.material = candidate
        renderer.render(current.scene, camera)
      } catch (cause) {
        problem = errorMessage(cause, 'GLSL を処理できませんでした。')
      } finally {
        renderer.debug.onShaderError = original
        if (problem) {
          mesh.material = previous
          candidate.dispose()
        } else previous.dispose()
        runtime.invalidate()
        setError(problem)
        setPending(false)
      }
    }, 300)
    return () => window.clearTimeout(timer)
  }, [runtime, mesh, program.vertex, program.fragment, program.id])
  function reset(id: string) {
    const next = shaderPresets.find(p => p.id === id)!
    setProgram(next)
    setShape(id === 'rim-overdraw' ? 'トーラスノット' : '平面')
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(program[source])
      toast('GLSL をコピーしました')
    } catch (cause) { fail(cause) }
  }
  return <>
    <label className="spread flex-wrap">プリセット
      <select value={program.id} onChange={e => reset(e.target.value)}>
        {shaderPresets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
    <p className="text-sm text-muted-foreground">{program.description}</p>
    <label className="spread">形状
      <select value={shape} onChange={e => setShape(e.target.value as Shape)}>
        {Object.keys(shapes).map(name => <option key={name}>{name}</option>)}
      </select>
    </label>
    {(['uTime', 'uIntensity', 'uRadius'] as const).map(key => <label key={key} className="field">
      <span className="spread num">{key}{key === 'uTime' && '（時間オフセット）'}<span>{program.uniforms[key].toFixed(2)}</span></span>
      <input type="range" min={0} max={key === 'uTime' ? 20 : 1} step={0.01} value={program.uniforms[key]}
        onChange={e => setProgram({ ...program, uniforms: { ...program.uniforms, [key]: +e.target.value } })} />
    </label>)}
    <div className="row flex-wrap">
      {(['vertex', 'fragment'] as const).map(key => <button key={key} aria-pressed={source === key}
        onClick={() => select(key)}>{key === 'vertex' ? 'Vertex' : 'Fragment'}</button>)}
      <button onClick={copy}>コピー</button>
      <button onClick={() => reset(program.id)}>リセット</button>
    </div>
    <textarea key={source} aria-label={source + ' GLSL'} aria-invalid={!!error} aria-describedby={error ? 'shader-error' : undefined}
      className="num w-full min-h-60 text-sm !leading-relaxed" spellCheck={false}
      wrap="off" value={program[source]} onChange={e => setProgram({ ...program, [source]: e.target.value })} />
    {error ? <p role="alert" id="shader-error" className="text-destructive whitespace-pre-wrap wrap-anywhere">直前のシェーダーを表示中{'\n'}{error}</p> :
      <StatusIndicator tone={!runtime || pending ? 'off' : 'ok'}>{!runtime ? '描画待ち' : pending ? '反映待ち' : '反映済み'}</StatusIndicator>}
  </>
}
