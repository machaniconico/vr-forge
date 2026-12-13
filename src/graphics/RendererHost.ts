import * as T from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

export function openRenderer(canvas: HTMLCanvasElement) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  try {
    const generator = new T.PMREMGenerator(renderer)
    const room = new RoomEnvironment()
    try {
      const environment = generator.fromScene(room, 0.08, 0.1, 50, { size: 64 })
      let disposed = false
      return {
        renderer, environment: environment.texture,
        dispose() {
          if (disposed) return
          disposed = true
          environment.dispose()
          renderer.dispose()
          if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
        },
      }
    } finally {
      room.dispose()
      generator.dispose()
    }
  } catch (error) {
    renderer.dispose()
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
    throw error
  }
}

export function createGpuTimer(renderer: T.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (!ext) return undefined
  let pending: WebGLQuery | null = null
  let active = false
  let sampled = 0
  return {
    poll() {
      if (!pending) return undefined
      if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        gl.deleteQuery(pending)
        pending = null
        return null
      }
      if (!gl.getQueryParameter(pending, gl.QUERY_RESULT_AVAILABLE)) return undefined
      const ms = Number(gl.getQueryParameter(pending, gl.QUERY_RESULT)) / 1e6
      gl.deleteQuery(pending)
      pending = null
      return ms
    },
    begin(now: number) {
      if (pending || now - sampled < 120) return
      pending = gl.createQuery()
      if (!pending) return
      sampled = now
      gl.beginQuery(ext.TIME_ELAPSED_EXT, pending)
      active = true
    },
    end() {
      if (!active) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      active = false
    },
    reset() {
      if (pending) gl.deleteQuery(pending)
      pending = null
    },
  }
}
