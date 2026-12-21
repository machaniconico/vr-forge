// Bundled as one self-contained script for the HMD browser.
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js'
import { colors } from './sceneColors'

const status = document.querySelector('p')!
async function preview() {
  const renderer = new T.WebGLRenderer({ antialias: true })
  renderer.xr.enabled = true
  document.body.append(renderer.domElement)
  const scene = new T.Scene()
  scene.background = new T.Color(colors.space)
  const camera = new T.PerspectiveCamera(55, 1, 0.01, 100)
  const controls = new OrbitControls(camera, renderer.domElement)
  camera.position.set(0, 1.35, 0.6)
  controls.target.set(0, 1.35, -2)
  controls.update()
  const resize = () => {
    if (renderer.xr.isPresenting) return
    renderer.setSize(innerWidth, innerHeight)
    camera.aspect = innerWidth / innerHeight
    camera.updateProjectionMatrix()
  }
  addEventListener('resize', resize)
  resize()
  const light = new T.DirectionalLight(colors.white, 2.5)
  light.position.set(3, 5, 2)
  scene.add(light, new T.HemisphereLight(colors.white, colors.steel, 2), new T.GridHelper(12, 24, colors.major, colors.grid))
  const model = document.body.dataset.model === 'true'
  const object = model ? (await new GLTFLoader().loadAsync('/model.glb')).scene
    : new T.Mesh(new T.TorusKnotGeometry(0.6, 0.2, 160, 32), new T.MeshStandardMaterial({ color: colors.right }))
  const sphere = new T.Box3().setFromObject(object).getBoundingSphere(new T.Sphere())
  const pivot = new T.Group()
  const centered = new T.Group()
  centered.position.copy(sphere.center).negate()
  centered.add(object)
  pivot.add(centered)
  pivot.scale.setScalar(0.85 / sphere.radius)
  pivot.position.copy(controls.target)
  scene.add(pivot)
  status.textContent = isSecureContext ? 'VR Forge' : 'VR モードは ADB 経由で localhost を開いてください。'
  if (isSecureContext) document.body.append(VRButton.createButton(renderer))
  renderer.setAnimationLoop(() => renderer.render(scene, camera))
}
preview().catch(() => { status.textContent = 'モデルまたは WebGL の初期化に失敗しました。' })
