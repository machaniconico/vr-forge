import type { ExportFile } from '@/lib/tauriBridge'
import type { HeadsetProfile } from './headsets'
import { generateCode } from './generators'
import { buildUnityAndroidManifest } from './projectPatch'

export const scaffoldLabels = {
  'unity-openxr': 'Unity 6 / URP + OpenXR + XRI',
  'unreal-openxr': 'Unreal Engine 5 / OpenXR',
  'godot-openxr': 'Godot 4 / OpenXR',
  'webxr-three': 'WebXR / Three.js + A-Frame',
} as const
export type ScaffoldId = keyof typeof scaffoldLabels
export interface ScaffoldOptions {
  id: ScaffoldId
  projectName: string
  headset: HeadsetProfile
  target?: 'quest' | 'pcvr'
  refreshRate?: number
}

function safeName(input: string) {
  const name = input.normalize('NFKC').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48)
  if (!name) return 'ForgeXR'
  return /^(?:\d|(?:con|aux|prn|nul|com\d|lpt\d)$)/i.test(name) ? 'XR_' + name : name
}

export function buildProjectScaffold({ id, projectName, headset: h, target, refreshRate }: ScaffoldOptions) {
  const name = safeName(projectName)
  const quest = target ? target === 'quest' : h.id.startsWith('quest')
  const hz = Math.round(refreshRate ?? (h.refreshRates.includes(90) ? 90 : h.refreshRates[0] || 90))
  const profile = `${quest ? 'Quest' : 'PCVR'} · 片眼 ${h.width} × ${h.height} · ${hz} Hz · FOV ${h.fovHorizontal}° × ${h.fovVertical}°`
  const files: ExportFile[] = []
  function add(relativePath: string, content: string) {
    files.push({ relativePath, content: content.trim() + '\n' })
  }
  let setup: string[]
  switch (id) {
    case 'unity-openxr':
      add('Packages/manifest.json', JSON.stringify({ dependencies: {
        'com.unity.render-pipelines.universal': '17.0.3',
        'com.unity.xr.openxr': '1.14.3',
        'com.unity.xr.interaction.toolkit': '3.0.8',
        'com.unity.inputsystem': '1.11.2',
        'com.unity.modules.androidjni': '1.0.0',
        'com.unity.modules.physics': '1.0.0',
        'com.unity.modules.xr': '1.0.0',
      } }, null, 2))
      add('Assets/VRForge/RigSetup.cs', `
using UnityEngine;
using Unity.XR.CoreUtils;
using UnityEngine.XR.Interaction.Toolkit;

// ${profile}
[RequireComponent(typeof(XROrigin))]
public sealed class RigSetup : MonoBehaviour
{
    void Start()
    {
        if (!GetComponent<XROrigin>().Camera)
            Debug.LogError("Assign the tracked Main Camera to XR Origin.");
        if (!FindFirstObjectByType<XRInteractionManager>())
            gameObject.AddComponent<XRInteractionManager>();
        Application.targetFrameRate = ${hz};
    }
}`)
      add('Assets/VRForge/QuestBuildConfig.cs', `
#if UNITY_EDITOR
using UnityEditor;
public static class QuestBuildConfig
{
    [MenuItem("VR Forge/Configure Quest")]
    static void Configure()
    {
        PlayerSettings.SetScriptingBackend(UnityEditor.Build.NamedBuildTarget.Android, ScriptingImplementation.IL2CPP);
        PlayerSettings.Android.targetArchitectures = AndroidArchitecture.ARM64;
#if UNITY_2023_1_OR_NEWER
        PlayerSettings.Android.applicationEntry = AndroidApplicationEntry.Activity;
#endif
        PlayerSettings.SetApplicationIdentifier(UnityEditor.Build.NamedBuildTarget.Android, "com.vrforge.xr${name.toLowerCase().replaceAll('_', '')}");
    }
}
#endif`)
      add('Assets/Plugins/Android/AndroidManifest.xml', buildUnityAndroidManifest(quest, true))
      setup = ['Unity 6.0 の空の URP プロジェクトに Assets をコピーし、Packages/manifest.json の dependencies を統合します。',
        `XR Plug-in Management の ${quest ? 'Android' : 'Standalone'} で OpenXR を有効にし、コントローラーの Interaction Profile を追加します。`,
        'XRI の Starter Assets をインポートし、シーンの既存カメラを XR Origin (VR) に置き換え、RigSetup を追加します。',
        quest ? 'Android に切り替え、VR Forge → Configure Quest を実行し、Meta Quest Support と Project Validation を確認してビルドします。' : 'PC の OpenXR ランタイムを起動し、Play で頭部追従を確認します。',
        'Unity 2023.1 以降では、VR Forge → Configure Quest が Android の Application Entry Point を `Activity` のみに設定し、同梱の `AndroidManifest.xml` の `UnityPlayerActivity` と一致させます。']
      break
    case 'unreal-openxr': {
      const [script, ini] = generateCode('unreal-vr-bridge', { unrealTarget: quest ? 'quest' : 'pcvr' })
      add('Config/DefaultEngine.ini', `; ${profile}
${ini.content.trim().replace('vr.InstancedStereo=False', 'vr.InstancedStereo=True')}
r.AntiAliasingMethod=3${quest ? '' : '\nr.MobileHDR=False'}`)
      add('Config/DefaultInput.ini', `
[/Script/Engine.InputSettings]
+ActionMappings=(ActionName="VRSelect",Key=OculusTouch_Right_Trigger_Click)
+ActionMappings=(ActionName="VRSelect",Key=LeftMouseButton)`)
      add('Scripts/vr_audit_editor.py', script.content.replace('vr_forge_ue_audit.py', 'vr_audit_editor.py'))
      setup = ['UE5 の VR Template でプロジェクトを作成し、エディターを閉じて Config の各セクションを統合します。',
        'OpenXR と Python Editor Script Plugin を有効化して再起動します。Enhanced Input 使用時は VRSelect を対応する Input Action に割り当てます。',
        'VR Preview で両眼を確認し、Python スクリプトを実行して Saved/vr-forge-ue-audit.json を確認します。']
      break
    }
    case 'godot-openxr':
      add('project.godot', `
; ${profile}
config_version=5

[application]
config/name="${name}"
run/main_scene="res://scenes/main_xr.tscn"

[xr]
openxr/enabled=true
shaders/enabled=true

[rendering]
renderer/rendering_method="${quest ? 'mobile' : 'forward_plus'}"
renderer/rendering_method.mobile="mobile"
anti_aliasing/quality/msaa_3d=${quest ? 1 : 2}`)
      add('scenes/main_xr.tscn', `
[gd_scene load_steps=3 format=3]

[ext_resource type="Script" path="res://scripts/xr_rig.gd" id="1_rig"]
[sub_resource type="BoxMesh" id="Box"]

[node name="Main" type="Node3D"]
script = ExtResource("1_rig")

[node name="Origin" type="XROrigin3D" parent="."]
[node name="Camera" type="XRCamera3D" parent="Origin"]
[node name="Left" type="XRController3D" parent="Origin"]
tracker = &"left_hand"
[node name="Right" type="XRController3D" parent="Origin"]
tracker = &"right_hand"

[node name="Target" type="MeshInstance3D" parent="."]
position = Vector3(0, 1.4, -3)
mesh = SubResource("Box")
[node name="Light" type="DirectionalLight3D" parent="."]
rotation_degrees = Vector3(-40, -20, 0)`)
      add('scripts/xr_rig.gd', `
extends Node3D

func _ready() -> void:
    var xr := XRServer.find_interface("OpenXR")
    if xr and (xr.is_initialized() or xr.initialize()):
        DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
        get_viewport().use_xr = true
        Engine.physics_ticks_per_second = ${hz}
    else:
        push_warning("Check the active OpenXR runtime")`)
      setup = ['Godot 4 で project.godot をインポートし、OpenXR のアクションマップを確認します。',
        quest ? 'Android のエクスポート設定で OpenXR と対象機種用のローダーを有効にし、実機へ転送します。' : 'OpenXR ランタイムを起動して F5 で実行します。',
        '正面の立方体が両眼に映り、頭部の動きに追従することを確認します。']
      break
    case 'webxr-three':
      add('package.json', JSON.stringify({ name: name.toLowerCase(), private: true, type: 'module',
        scripts: { dev: 'vite', build: 'vite build' }, dependencies: { three: '^0.187.0', aframe: '^1.7.1' },
        devDependencies: { vite: '^8.4.2', '@types/three': '^0.187.0', typescript: '^6.0.0' } }, null, 2))
      add('index.html', `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>${name}</title></head>
<body style="margin:0;overflow:hidden"><script type="module" src="/src/main.ts"></script></body></html>`)
      add('aframe.html', `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><title>${name} / A-Frame</title>
<script type="module" src="/src/aframe.ts"></script></head>
<body><a-scene><a-box position="0 1.5 -3" color="orange"></a-box>
<a-entity laser-controls="hand: right"></a-entity></a-scene></body></html>`)
      add('src/aframe.ts', "import 'aframe'")
      add('vite.config.ts', `import { defineConfig } from 'vite'
export default defineConfig({
  build: { rolldownOptions: { input: ['index.html', 'aframe.html'] } }
})`)
      add('src/main.ts', `import * as THREE from 'three'
import { XRButton } from 'three/addons/webxr/XRButton.js'

// ${profile}
const renderer = new THREE.WebGLRenderer({ antialias: true })
renderer.xr.enabled = true
renderer.setPixelRatio(Math.min(devicePixelRatio, ${quest ? 1 : 2}))
document.body.append(renderer.domElement, XRButton.createButton(renderer))
const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(${h.fovVertical || 75}, 1, 0.05, 100)
camera.position.y = 1.5
function resize() {
  renderer.setSize(innerWidth, innerHeight)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
resize()
window.addEventListener('resize', resize)
const target = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshNormalMaterial())
target.position.set(0, 1.5, -3)
scene.add(target)
const ray = new THREE.Raycaster()
for (const index of [0, 1]) {
  const controller = renderer.xr.getController(index)
  controller.addEventListener('selectstart', () => {
    ray.setFromXRController(controller)
    if (ray.intersectObject(target).length) target.rotation.y += Math.PI / 4
  })
  scene.add(controller)
}
renderer.setAnimationLoop(() => renderer.render(scene, camera))`)
      setup = ['Node.js 24 で npm install、npm run dev の順に実行します。',
        'localhost または HTTPS で開き、START XR から入り、立方体に向けてトリガーを押します。',
        'A-Frame 版は /aframe.html で開きます。npm run build で両ページを出力します。']
  }
  const guide = `# ${name} / ${scaffoldLabels[id]}\n\n${h.name} · ${profile}\n\n解像度・視野角・周波数は設計目標です。実際の両眼投影と表示モードはランタイムで確認してください。\n\n## セットアップ\n\n${setup.map((step, i) => `${i + 1}. ${step}`).join('\n')}\n`
  add('README.md', guide)
  return { name, files, guide, profile }
}
