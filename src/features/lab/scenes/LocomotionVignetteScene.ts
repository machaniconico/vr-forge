import * as T from 'three'
import { calculateComfortScore } from '@/core/comfort'
import { colors as c } from '../sceneColors'
import { V, read, solid, stage, type LabScene } from './types'
export const locomotion: LabScene = {
  id: 'locomotion',
  name: 'Locomotion',
  controls: () => [
    ['locomotion', '移動', ['smooth', 'teleport']],
    ['rotation', '旋回', ['snap', 'smooth']],
    ['speedMps', '速度', 2, 0.5, 6, 0.1, 'm/s'],
    ['vignettePercent', 'ビネット', 35, 0, 100, 1, '%'],
    ['reference', '静的リファレンス', true],
    ['auto', '自動デモ', !matchMedia('(prefers-reduced-motion: reduce)').matches],
  ],
  create(p) {
    const scene = stage(0, 80),
      speed = +p.speedMps,
      vignette = +p.vignettePercent,
      snap = p.rotation === 'snap',
      smooth = p.locomotion === 'smooth'
    scene.fog = new T.Fog(c.space, 4, 30)
    const hall = new T.Group()
    hall.add(scene.children[0])
    scene.add(hall)
    for (let i = -9; i <= 9; i++) {
      for (const side of [-1, 1]) {
        const x = 4 * side,
          z = i * 4
        solid(hall, new T.BoxGeometry(0.55, 5, 0.55), c.steel, new V(x, 2.5, z))
        solid(hall, new T.BoxGeometry(0.58, 0.16, 0.58), side === 1 ? c.left : c.right, new V(x, 1.6, z))
        solid(hall, new T.BoxGeometry(0.08, 0.045, 3.6), c.glass, new V(side * 1.4, 0.02, z))
      }
      solid(hall, new T.BoxGeometry(8.5, 0.26, 0.54), c.deep, new V(0, 5, i * 4))
      solid(
        hall,
        new T.DodecahedronGeometry(0.58),
        i % 2 ? c.violet : c.cold,
        new V(i % 2 ? 2.8 : -2.8, 0.65, i * 4),
      )
    }
    const mask = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.ShaderMaterial({
        uniforms: { strength: { value: vignette / 100 }, reference: { value: p.reference ? 1 : 0 } },
        vertexShader: 'varying vec2 pos; void main(){pos=position.xy;gl_Position=vec4(pos,0.,1.);}',
        fragmentShader:
          'varying vec2 pos; uniform float strength; uniform float reference; void main(){float d=length(pos);float a=strength*smoothstep(0.94-strength*.72,1.05,d);float ring=reference*(1.-smoothstep(.002,.006,abs(d-.033)));float rail=reference*(1.-smoothstep(.002,.006,abs(pos.y+.82)))*step(abs(pos.x),.42);float mark=max(rail,ring);gl_FragColor=vec4(vec3(mark),max(mark,a));}',
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    )
    mask.frustumCulled = false
    mask.renderOrder = 100
    scene.add(mask)
    const comfort = calculateComfortScore({
      locomotion: smooth ? 'smooth' : 'teleport',
      rotation: snap ? 'snap' : 'smooth',
      speedMps: speed,
      accelerationMps2: 1,
      angularSpeedDeg: 60,
      vignettePercent: vignette,
      frameTimeMs: 10,
      targetHz: 90,
      motionToPhotonMs: 20,
      horizonStable: true,
    })
    let travel = 0,
      step = 0,
      turn = 0,
      angle = 0
    return {
      scene,
      eye: new V(0, 1.6, 3),
      target: new V(0, 1.6, -4),
      readings: [
        read('speed', '速度', speed, 'm/s'),
        read('mask', 'ビネット', vignette, '%'),
        read('score', 'Comfort', comfort.score, '/ 100', comfort.score < 80),
      ],
      frame(dt, keys) {
        step -= dt
        turn -= dt
        const dir = keys.has('s') ? -1 : keys.has('w') || p.auto ? 1 : 0
        const spin = keys.has('a') ? -1 : keys.has('d') ? 1 : 0
        if (spin && (!snap || turn <= 0)) {
          angle += spin * (snap ? Math.PI / 6 : (dt * Math.PI) / 3)
          turn = 0.35
        }
        hall.rotation.y = angle
        if (dir && (smooth || step <= 0)) {
          travel = (travel + dir * speed * (smooth ? dt : 1)) % 8
          step = 1
        }
        // Rotate the corridor around the viewer, including its ground reference.
        hall.position.set(Math.sin(angle) * (travel - 3), 0, 3 + Math.cos(angle) * (travel - 3))
        if (!dir) step = 0
      },
    }
  },
}
