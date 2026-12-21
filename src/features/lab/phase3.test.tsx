import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { Mesh, BufferGeometry, ShaderMaterial } from 'three'
import { HEADSETS } from '@/core/headsets'
import { ShaderPlayground, shaderScene } from './ShaderPlayground'
import { PreviewPanel } from './PreviewPanel'
import { dispose } from './scenes/types'

it('renders the editor and desktop guidance without requiring WebGL or IPC', () => {
  const panel = renderToStaticMarkup(<PreviewPanel loading={false} />)
  expect(panel).toContain('デスクトップ版')
  expect(panel).not.toContain('配信を開始')
  const editor = renderToStaticMarkup(<ShaderPlayground runtime={null} />)
  expect(editor).toContain('aria-label="fragment GLSL"')
  expect(editor.match(/type="range"/g)).toHaveLength(3)
})

it('advances time and rotation with Lab frames and releases the shader', () => {
  const controller = shaderScene.create({}, HEADSETS[0])
  const mesh = controller.scene.getObjectByName('shader-preview') as Mesh<BufferGeometry, ShaderMaterial>
  let released = false
  mesh.material.addEventListener('dispose', () => { released = true })
  mesh.userData.offset = 1
  controller.frame!(0.1, new Set(), 100)
  expect(mesh.material.uniforms.uTime.value).toBeCloseTo(1.1)
  const rotation = mesh.rotation.y
  expect(rotation).toBeGreaterThan(0)
  controller.frame!(0, new Set(), undefined)
  expect(mesh.rotation.y).toBe(rotation)
  dispose(controller.scene)
  expect(released).toBe(true)
})
