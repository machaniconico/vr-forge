import * as T from 'three'
import { calculateComfortScore } from '@/core/comfort'
import { colors as c } from '../sceneColors'
import { demoMotionAllowed, V, read, stage, type LabScene, type LabSceneController } from './types'

function corridor(scene: T.Scene) {
  const hall = new T.Group()
  scene.add(hall)
  const sections = Array.from({ length: 19 }, (_, i) => (i - 9) * 4)
  function instances(geometry: T.BufferGeometry, color: string, positions: T.Vector3[], emissive = false) {
    const mesh = new T.InstancedMesh(geometry, new T.MeshStandardMaterial({
      color, roughness: 0.42, metalness: 0.35,
      ...(emissive ? { emissive: color, emissiveIntensity: 0.38 } : {}),
    }), positions.length)
    const matrix = new T.Matrix4()
    positions.forEach((p, i) => mesh.setMatrixAt(i, matrix.setPosition(p)))
    hall.add(mesh)
  }
  for (const side of [-1, 1]) {
    instances(new T.BoxGeometry(0.55, 5, 0.55), c.steel, sections.map((z) => new V(4 * side, 2.5, z)))
    instances(new T.BoxGeometry(0.58, 0.16, 0.58), side > 0 ? c.left : c.right, sections.map((z) => new V(4 * side, 1.6, z)), true)
    instances(new T.BoxGeometry(0.08, 0.045, 3.6), c.glass, sections.map((z) => new V(side * 1.4, 0.03, z)), true)
    instances(new T.DodecahedronGeometry(0.58), side > 0 ? c.violet : c.cold, sections.filter((_, i) => i % 2 === Number(side > 0)).map((z) => new V(side * 2.8, 0.65, z)))
  }
  instances(new T.BoxGeometry(8.5, 0.26, 0.54), c.deep, sections.map((z) => new V(0, 5, z)))
  return hall
}

export const locomotion: LabScene = {
  id: 'locomotion',
  name: 'Locomotion',
  controls: (h) => [
    ['locomotion', '移動方式', ['smooth', 'teleport']],
    ['rotation', '旋回方式', ['snap', 'smooth']],
    ['speedMps', '移動速度', 2, 0.5, 6, 0.1, 'm/s'],
    ['turnSpeed', '連続旋回速度', 60, 15, 180, 5, 'deg/s'],
    ['vignettePercent', 'ビネット（B）', 35, 0, 100, 1, '%'],
    ['variant', '比較条件', ['B ビネットあり', 'A ビネットなし']],
    ['targetHz', '目標更新頻度', h.refreshRates[0] || 90, 30, 144, 1, 'Hz'],
    ['reference', '静的リファレンス', true],
    ['auto', '自動移動', demoMotionAllowed()],
  ],
  create(initial) {
    let p = initial
    const scene = stage(0)
    scene.fog = new T.Fog(c.space, 5, 35)
    const hall = corridor(scene)
    const mask = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
      uniforms: { strength: { value: 0 }, reference: { value: 1 }, marker: { value: new T.Color(c.white) } },
      vertexShader: 'varying vec2 pos; void main(){pos=position.xy;gl_Position=vec4(pos,0.,1.);}',
      fragmentShader: `
        varying vec2 pos;
        uniform float strength, reference;
        uniform vec3 marker;
        void main() {
          float d = length(pos);
          float a = strength * smoothstep(0.94 - strength * 0.72, 1.05, d);
          float ring = 1.0 - smoothstep(0.002, 0.006, abs(d - 0.033));
          float rail = (1.0 - smoothstep(0.002, 0.006, abs(pos.y + 0.82))) * step(abs(pos.x), 0.42);
          float mark = reference * max(ring, rail);
          gl_FragColor = vec4(marker * mark, max(mark, a));
          #include <colorspace_fragment>
        }`,
      transparent: true, depthTest: false, depthWrite: false,
    }))
    mask.frustumCulled = false
    mask.renderOrder = 100
    scene.add(mask)
    let travel = 0, nextStep = 0, nextTurn = 0, angle = 0
    let velocity = 0, acceleration = 0, angular = 0, observed: number | undefined
    function readings() {
      const targetHz = Number(p.targetHz ?? 90)
      const budget = 1000 / targetHz
      const vignette = p.variant === 'A ビネットなし' ? 0 : Number(p.vignettePercent)
      const comfort = calculateComfortScore({
        locomotion: p.locomotion === 'smooth' && velocity !== 0 ? 'smooth' : 'teleport',
        rotation: p.rotation === 'smooth' && angular !== 0 ? 'smooth' : 'snap',
        speedMps: Math.abs(velocity), accelerationMps2: acceleration, angularSpeedDeg: angular,
        vignettePercent: vignette, frameTimeMs: observed ?? budget, targetHz,
        motionToPhotonMs: 0, horizonStable: true,
      })
      mask.material.uniforms.strength.value = vignette / 100
      mask.material.uniforms.reference.value = p.reference ? 1 : 0
      controller.readings = [
        read('speed', '連続移動速度', Math.abs(velocity).toFixed(1), 'm/s'),
        read('turn', '連続旋回速度', angular.toFixed(0), 'deg/s'),
        read('mask', 'ビネット', vignette, '%'),
        read('frame', 'フレーム間隔 / 予算', (observed?.toFixed(1) ?? '未計測') + ' / ' + budget.toFixed(1), 'ms', (observed ?? 0) > budget),
        read('score', '快適性スコア（推定）', comfort.score, '/ 100', comfort.score < 80),
      ]
    }
    let meterTime = 0
    const controller: LabSceneController = {
      scene, eye: new V(0, 1.6, 3), target: new V(0, 1.6, -4), readings: [],
      continuous: () => !!p.auto || velocity !== 0 || angular !== 0,
      updateParams(next) { p = next; readings() },
      frame(dt, keys, frameMs) {
        observed = frameMs
        const direction = keys.has('s') ? -1 : keys.has('w') || p.auto ? 1 : 0
        const spin = keys.has('a') ? -1 : keys.has('d') ? 1 : 0
        const snap = p.rotation === 'snap'
        const smooth = p.locomotion === 'smooth'
        angular = snap ? 0 : Math.abs(spin) * Number(p.turnSpeed ?? 60)
        nextStep -= dt
        nextTurn -= dt
        if (spin && (snap ? nextTurn <= 0 : dt > 0)) {
          angle += spin * (snap ? 30 : angular * dt) * Math.PI / 180
          nextTurn = 0.35
        }
        const requested = smooth ? direction * Number(p.speedMps) : 0
        const change = dt ? T.MathUtils.clamp(requested - velocity, -3 * dt, 3 * dt) : 0
        velocity = dt ? velocity + change : 0
        acceleration = dt ? Math.abs(change / dt) : 0
        if (smooth) travel = (travel + velocity * dt) % 8
        else if (dt > 0 && direction && nextStep <= 0) {
          travel = (travel + direction * Number(p.speedMps)) % 8
          nextStep = 1
        }
        if (!direction) nextStep = 0
        hall.rotation.y = angle
        hall.position.set(Math.sin(angle) * (travel - 3), 0, 3 + Math.cos(angle) * (travel - 3))
        meterTime += dt
        if (!dt || meterTime >= 0.12 || (!direction && !spin && velocity === 0)) {
          readings()
          meterTime = 0
        }
      },
    }
    readings()
    return controller
  },
}
