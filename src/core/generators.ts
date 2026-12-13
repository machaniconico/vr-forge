import { normalizeDashes } from './content'

export type GeneratorId = 'unity-xri' | 'unity-editor-bridge' | 'unity-udonsharp' | 'urp-vr-shader' |
  'openxr-cpp' | 'blender-bridge' | 'unreal-vr-bridge' | 'vrchat-osc'
export interface GeneratedFile { filename: string; language: string; content: string }
export interface GeneratorOptions {
  xriVariant?: 'grab' | 'physics-hand' | 'comfort-vignette'
  unrealTarget?: 'quest' | 'pcvr'
  oscPort?: number
  oscParameter?: string
}
const file = (filename: string, language: string, content: string): GeneratedFile => ({
  filename, language, content: normalizeDashes(content.trim()) + '\n',
})

const xriGrab = `
using UnityEngine;
using UnityEngine.XR.Interaction.Toolkit.Interactables;

// XRI 3.x: assign a collider to XRGrabInteractable and an optional attach transform.
[RequireComponent(typeof(Rigidbody), typeof(XRGrabInteractable))]
public sealed class ForgeGrab : MonoBehaviour
{
    void Awake()
    {
        var grab = GetComponent<XRGrabInteractable>();
        grab.throwOnDetach = true;
        grab.throwSmoothingDuration = 0.18f;
        grab.trackPosition = true;
        grab.trackRotation = true;
        var body = GetComponent<Rigidbody>();
        body.interpolation = RigidbodyInterpolation.Interpolate;
        body.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
    }
}
`
const xriHand = `
using UnityEngine;

// Unity 6: point target at a tracked controller. Use a non-trigger collider on the hand.
[RequireComponent(typeof(Rigidbody))]
public sealed class ForgePhysicsHand : MonoBehaviour
{
    [SerializeField] Transform target;
    [SerializeField, Min(0.1f)] float followRate = 16;
    [SerializeField, Min(0.1f)] float maxSpeed = 5;
    Rigidbody body;

    void Awake()
    {
        body = GetComponent<Rigidbody>();
        body.useGravity = false;
        body.isKinematic = false;
        body.interpolation = RigidbodyInterpolation.Interpolate;
        body.collisionDetectionMode = CollisionDetectionMode.ContinuousDynamic;
        body.maxAngularVelocity = 15;
    }

    void FixedUpdate()
    {
        if (!target) return;
        body.linearVelocity = Vector3.ClampMagnitude((target.position - body.position) * followRate, maxSpeed);
        var delta = target.rotation * Quaternion.Inverse(body.rotation);
        delta.ToAngleAxis(out float angle, out Vector3 axis);
        if (angle > 180) angle -= 360;
        body.angularVelocity = Mathf.Abs(angle) < 0.01f
            ? Vector3.zero
            : Vector3.ClampMagnitude(axis * (angle * Mathf.Deg2Rad * followRate), body.maxAngularVelocity);
    }
}
`
const xriVignette = `
using UnityEngine;
using UnityEngine.InputSystem;

// Assign Move and a CanvasGroup on a camera-relative overlay with a transparent center.
// Let the XR input action manager own action enabling and disabling.
public sealed class ForgeComfortVignette : MonoBehaviour
{
    [SerializeField] InputActionReference move;
    [SerializeField] CanvasGroup overlay;
    [SerializeField, Range(0, 1)] float maxOpacity = 0.65f;
    [SerializeField, Min(0.1f)] float fadePerSecond = 4;

    void Update()
    {
        if (!overlay) return;
        var action = move ? move.action : null;
        float amount = action != null && action.enabled ? action.ReadValue<Vector2>().magnitude : 0;
        overlay.alpha = Mathf.MoveTowards(overlay.alpha, maxOpacity * Mathf.Clamp01(amount),
            fadePerSecond * Time.unscaledDeltaTime);
    }

    void OnDisable()
    {
        if (overlay) overlay.alpha = 0;
    }
}
`
const unityAudit = `
using System;
using System.IO;
using UnityEditor;
using UnityEngine;
using UnityEngine.XR;

// Assets/Editor/VRForgeEditorBridge.cs
public static class VRForgeEditorBridge
{
    [MenuItem("Tools/VR Forge/Export Editor Audit")]
    static void Export()
    {
        var path = EditorUtility.SaveFilePanel("Export VR Forge audit", "", "unity-audit", "json");
        if (string.IsNullOrEmpty(path)) return;
        var metrics = new Metrics
        {
            drawCalls = UnityStats.drawCalls,
            skinnedMeshes = UnityEngine.Object.FindObjectsByType<SkinnedMeshRenderer>(FindObjectsSortMode.None).Length,
            singlePass = XRSettings.stereoRenderingMode != XRSettings.StereoRenderingMode.MultiPass,
            msaaSamples = QualitySettings.antiAliasing
        };
        var warnings = new System.Collections.Generic.List<string>
        {
            "Draw calls are an Editor frame sample. Profile a target-device build for submission."
        };
        // URP stores MSAA on its pipeline asset rather than in QualitySettings.
        var pipeline = UnityEngine.Rendering.GraphicsSettings.currentRenderPipeline;
        if (pipeline != null)
        {
            var msaa = new SerializedObject(pipeline).FindProperty("m_MSAA");
            if (msaa != null) metrics.msaaSamples = msaa.intValue;
            else warnings.Add("MSAA value comes from QualitySettings; review the active render pipeline.");
        }
        if (!XRSettings.isDeviceActive) warnings.Add("XR is inactive. Verify stereo mode with the headset running.");
        if (!metrics.singlePass) warnings.Add("Verify Single-Pass Instanced and shader stereo macros.");
        if (metrics.msaaSamples != 4) warnings.Add("Compare MSAA 4x on target hardware.");
        File.WriteAllText(path, JsonUtility.ToJson(new Audit { metrics = metrics, warnings = warnings.ToArray() }, true));
    }

    [Serializable] class Metrics
    {
        public int drawCalls, skinnedMeshes, msaaSamples;
        public bool singlePass;
    }

    [Serializable] class Audit
    {
        public int schemaVersion = 1;
        public string engine = "unity";
        public Metrics metrics;
        public string[] warnings;
    }
}
`
const udon = `
using UdonSharp;
using UnityEngine;
using VRC.SDKBase;
using VRC.Udon.Common.Interfaces;
using VRC.SDK3.UdonNetworkCalling;

[UdonBehaviourSyncMode(BehaviourSyncMode.Manual)]
public class ForgeSyncedToggle : UdonSharpBehaviour
{
    [SerializeField] GameObject localVisual;
    [SerializeField] bool allowNonOwnerRequests;
    [UdonSynced] private bool isOn;

    private void Start() => Apply();
    public override void Interact()
    {
        if (Networking.IsOwner(gameObject)) ToggleAsOwner();
        else if (allowNonOwnerRequests) SendCustomNetworkEvent(NetworkEventTarget.Owner, nameof(ToggleAsOwner));
    }

    [NetworkCallable(3)]
    public void ToggleAsOwner()
    {
        if (!Networking.IsOwner(gameObject) || (NetworkCalling.InNetworkCall && !allowNonOwnerRequests)) return;
        isOn = !isOn;
        RequestSerialization();
        Apply();
    }

    public override void OnDeserialization() => Apply();

    private void Apply()
    {
        if (localVisual != null && localVisual.activeSelf != isOn) localVisual.SetActive(isOn);
    }
}
`
const shader = `
Shader "VR Forge/Stereo Unlit"
{
    Properties { _BaseMap ("Base Map", 2D) = "white" {} _BaseColor ("Color", Color) = (1,1,1,1) }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass
        {
            Tags { "LightMode"="SRPDefaultUnlit" }
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
            TEXTURE2D(_BaseMap);
            SAMPLER(sampler_BaseMap);
            CBUFFER_START(UnityPerMaterial)
                float4 _BaseMap_ST;
                half4 _BaseColor;
            CBUFFER_END
            struct Attributes
            {
                float4 positionOS : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };
            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };
            Varyings Vert(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionCS = TransformObjectToHClip(input.positionOS.xyz);
                output.uv = TRANSFORM_TEX(input.uv, _BaseMap);
                return output;
            }
            half4 Frag(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                return SAMPLE_TEXTURE2D(_BaseMap, sampler_BaseMap, input.uv) * _BaseColor;
            }
            ENDHLSL
        }
    }
}
`
const actionMap = {
  actionSet: 'gameplay',
  subactionPaths: ['/user/hand/left', '/user/hand/right'],
  actions: [{ name: 'grab', localizedName: 'Grab', type: 'boolean' }, { name: 'aim', localizedName: 'Aim pose', type: 'pose' }],
  bindings: [{ interactionProfile: '/interaction_profiles/khr/simple_controller', suggestions: [
    { action: 'grab', path: '/user/hand/left/input/select/click' }, { action: 'grab', path: '/user/hand/right/input/select/click' },
    { action: 'aim', path: '/user/hand/left/input/aim/pose' }, { action: 'aim', path: '/user/hand/right/input/aim/pose' },
  ] }],
}
const openxr = `
#include <openxr/openxr.h>
#include <stdexcept>

// Connect a platform graphics binding and build actions from action-map.json before entering the loop.
void Check(XrResult result) {
    if (XR_FAILED(result)) throw std::runtime_error("OpenXR call failed");
}

XrInstance CreateInstance(const char* graphicsExtension) {
    XrInstanceCreateInfo info{XR_TYPE_INSTANCE_CREATE_INFO};
    const char name[] = "VR Forge";
    for (unsigned i = 0; i < sizeof(name); ++i) info.applicationInfo.applicationName[i] = name[i];
    info.applicationInfo.apiVersion = XR_MAKE_VERSION(1, 0, 0);
    info.enabledExtensionCount = 1;
    info.enabledExtensionNames = &graphicsExtension;
    XrInstance instance = XR_NULL_HANDLE;
    Check(xrCreateInstance(&info, &instance));
    return instance;
}

XrSession CreateSession(XrInstance instance, const void* graphicsBinding) {
    XrSystemGetInfo systemInfo{XR_TYPE_SYSTEM_GET_INFO};
    systemInfo.formFactor = XR_FORM_FACTOR_HEAD_MOUNTED_DISPLAY;
    XrSessionCreateInfo info{XR_TYPE_SESSION_CREATE_INFO};
    info.next = graphicsBinding;
    Check(xrGetSystem(instance, &systemInfo, &info.systemId));
    XrSession session = XR_NULL_HANDLE;
    Check(xrCreateSession(instance, &info, &session));
    return session;
}

void Frame(XrSession session) {
    XrFrameWaitInfo wait{XR_TYPE_FRAME_WAIT_INFO};
    XrFrameState state{XR_TYPE_FRAME_STATE};
    Check(xrWaitFrame(session, &wait, &state));
    XrFrameBeginInfo begin{XR_TYPE_FRAME_BEGIN_INFO};
    Check(xrBeginFrame(session, &begin));
    XrFrameEndInfo end{XR_TYPE_FRAME_END_INFO};
    end.displayTime = state.predictedDisplayTime;
    end.environmentBlendMode = XR_ENVIRONMENT_BLEND_MODE_OPAQUE; // Select a runtime-supported mode.
    // When shouldRender is true, locate views, acquire/wait/release swapchains, then attach projection layers.
    Check(xrEndFrame(session, &end)); // Submit zero layers until a renderer is supplied.
}

bool PollSession(XrInstance instance, XrSession session, bool& running) {
    XrEventDataBuffer event{XR_TYPE_EVENT_DATA_BUFFER};
    for (;;) {
        const XrResult result = xrPollEvent(instance, &event);
        if (result == XR_EVENT_UNAVAILABLE) return true;
        Check(result);
        if (event.type == XR_TYPE_EVENT_DATA_INSTANCE_LOSS_PENDING) return false;
        if (event.type == XR_TYPE_EVENT_DATA_SESSION_STATE_CHANGED) {
            const auto& change = reinterpret_cast<const XrEventDataSessionStateChanged&>(event);
            if (change.session == session && change.state == XR_SESSION_STATE_READY) {
                XrSessionBeginInfo begin{XR_TYPE_SESSION_BEGIN_INFO};
                begin.primaryViewConfigurationType = XR_VIEW_CONFIGURATION_TYPE_PRIMARY_STEREO;
                Check(xrBeginSession(session, &begin));
                running = true;
            } else if (change.session == session && change.state == XR_SESSION_STATE_STOPPING) {
                running = false;
                Check(xrEndSession(session));
            } else if (change.session == session &&
                       (change.state == XR_SESSION_STATE_EXITING || change.state == XR_SESSION_STATE_LOSS_PENDING)) {
                return false;
            }
        }
        event = XrEventDataBuffer{XR_TYPE_EVENT_DATA_BUFFER};
    }
}

// Each iteration: poll platform events, call PollSession, then Frame if running.
// On exit destroy session-owned spaces and swapchains, the session, then the instance.
`
const blender = `
bl_info = {"name": "VR Forge Audit", "blender": (4, 2, 0), "category": "Import-Export"}

import bpy
import json
from math import isclose
from bpy_extras.io_utils import ExportHelper


def audit(scene):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    warnings, materials = [], set()
    triangles, polygons = 0, 0
    if isclose(scene.unit_settings.scale_length, 0.01, rel_tol=0.01):
        warnings.append("Scene unit scale is 0.01; confirm the Unreal FBX import does not add another 100x conversion.")
    for obj in scene.objects:
        if obj.type not in {"MESH", "ARMATURE"}:
            continue
        scales = tuple(obj.scale)
        if any(not isclose(v, 1.0, abs_tol=0.001) for v in scales):
            warnings.append(f"{obj.name}: unapplied local scale {scales}")
        if max(map(abs, scales)) - min(map(abs, scales)) > 0.001:
            warnings.append(f"{obj.name}: non-uniform scale")
        if any(v < 0 for v in scales) or obj.matrix_world.to_3x3().determinant() < 0:
            warnings.append(f"{obj.name}: negative scale or mirrored transform")
        if any(isclose(abs(v), 100.0, rel_tol=0.01) for v in scales):
            warnings.append(f"{obj.name}: 100x scale; confirm FBX and Unreal centimeter conversion.")
        if obj.type == "ARMATURE":
            if obj.name.casefold() == "armature":
                warnings.append(f"{obj.name}: Unreal FBX importer may treat the Armature name specially; verify root bone import.")
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        try:
            mesh.calc_loop_triangles()
            triangles += len(mesh.loop_triangles)
            polygons += len(mesh.polygons)
            materials.update(mat.name for mat in mesh.materials if mat)
            if len(mesh.uv_layers) < 2:
                warnings.append(f"{obj.name}: UV2 lightmap channel is missing.")
        finally:
            evaluated.to_mesh_clear()
    clean = lambda text: text.replace(chr(0x2014), "-").replace(chr(0x2015), "-")
    return {"schemaVersion": 1, "engine": "blender",
            "metrics": {"triangles": triangles, "polygons": polygons, "materials": len(materials)},
            "warnings": [clean(text) for text in warnings]}


class VRFORGE_OT_export(bpy.types.Operator, ExportHelper):
    bl_idname = "export_scene.vr_forge_audit"
    bl_label = "Export VR Forge Audit"
    filename_ext = ".json"

    def execute(self, context):
        with open(self.filepath, "w", encoding="utf-8") as output:
            json.dump(audit(context.scene), output, ensure_ascii=False, indent=2)
        return {"FINISHED"}


def menu(self, context):
    self.layout.operator(VRFORGE_OT_export.bl_idname, text="VR Forge Audit (.json)")


def register():
    bpy.utils.register_class(VRFORGE_OT_export)
    bpy.types.TOPBAR_MT_file_export.append(menu)


def unregister():
    bpy.types.TOPBAR_MT_file_export.remove(menu)
    bpy.utils.unregister_class(VRFORGE_OT_export)


if __name__ == "__main__":
    register()
`
const unreal = `
"""Enable Python Editor Script Plugin, then run py vr_forge_ue_audit.py in UE Editor."""
import configparser
import json
import os
import unreal

SECTION = "/Script/Engine.RendererSettings"


def audit():
    config = configparser.ConfigParser(interpolation=None, strict=False)
    config.read(os.path.join(unreal.Paths.project_config_dir(), "DefaultEngine.ini"), encoding="utf-8-sig")
    metrics = {}
    warnings = ["Project configuration only. Confirm effective device profile settings and stat unit/stat RHI on device."]
    for key, field in [("r.ForwardShading", "forwardShading"), ("vr.InstancedStereo", "instancedStereo"),
                       ("vr.MobileMultiView", "mobileMultiView")]:
        value = config.get(SECTION, key, fallback="").strip().lower()
        if value in {"true", "false", "0", "1"}:
            metrics[field] = value in {"true", "1"}
    mobile = metrics.get("mobileMultiView", False)
    aa_key = "r.Mobile.AntiAliasing" if mobile else "r.DefaultFeature.AntiAliasing"
    samples_key = "r.MSAACount"
    aa = config.get(SECTION, aa_key, fallback="").strip()
    samples = config.get(SECTION, samples_key, fallback="").strip()
    if aa and aa != "3":
        metrics["msaaSamples"] = 0
    elif aa == "3" and samples.isdecimal():
        metrics["msaaSamples"] = int(samples)
    if not any(metrics.get(key) for key in ("instancedStereo", "mobileMultiView")):
        warnings.append("Verify Instanced Stereo or Mobile Multi-View for the selected renderer.")
    if metrics.get("msaaSamples") != 4:
        warnings.append("Verify MSAA 4x and compare cost on a packaged build.")
    return {"schemaVersion": 1, "engine": "unreal", "metrics": metrics, "warnings": warnings}


target = os.path.join(unreal.Paths.project_saved_dir(), "vr-forge-ue-audit.json")
with open(target, "w", encoding="utf-8") as output:
    json.dump(audit(), output, ensure_ascii=False, indent=2)
unreal.log("VR Forge audit: " + target)
`
const rendererSection = '[/Script/Engine.RendererSettings]'
const unrealPresets = {
  quest: `${rendererSection}
r.Mobile.ShadingPath=0
r.MobileHDR=False
r.ForwardShading=True
vr.InstancedStereo=False
vr.MobileMultiView=True
r.Mobile.AntiAliasing=3
r.MSAACount=4`,
  pcvr: `${rendererSection}
r.ForwardShading=True
vr.InstancedStereo=True
vr.MobileMultiView=False
r.DefaultFeature.AntiAliasing=3
r.MSAACount=4`,
}

function oscFiles(options: GeneratorOptions): GeneratedFile[] {
  const port = options.oscPort ?? 9000
  const parameter = options.oscParameter ?? 'ForgeToggle'
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[A-Za-z0-9_]{1,64}$/.test(parameter)) throw new RangeError('OSC ポートまたはアバターパラメータ名が無効です')
  const address = `/avatar/parameters/${parameter}`
  return [
    file('avatar-osc.json', 'json', JSON.stringify({
      id: 'REPLACE_WITH_AVATAR_ID', name: 'VR Forge', parameters: [{ name: parameter, input: { address, type: 'Bool' }, output: { address, type: 'Bool' } }],
    }, null, 2)),
    file('send_osc.py', 'python', `
import socket

def string(value):
    raw = value.encode("utf-8") + bytes(1)
    return raw + bytes((-len(raw)) % 4)

with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
    client.sendto(string("${address}") + string(",T"), ("127.0.0.1", ${port}))
`),
    file('send-osc.mjs', 'javascript', `
import { createSocket } from 'node:dgram'

function oscString(value) {
  const length = Buffer.byteLength(value) + 1
  const field = Buffer.alloc(Math.ceil(length / 4) * 4)
  field.write(value)
  return field
}

const socket = createSocket('udp4')
const packet = Buffer.concat([oscString('${address}'), oscString(',T')])
socket.send(packet, ${port}, '127.0.0.1', (error) => {
  if (error) {
    console.error(error.message)
    process.exitCode = 1
  }
  socket.close()
})
`),
  ]
}

const xriFiles = {
  grab: file('ForgeGrab.cs', 'csharp', xriGrab),
  'physics-hand': file('ForgePhysicsHand.cs', 'csharp', xriHand),
  'comfort-vignette': file('ForgeComfortVignette.cs', 'csharp', xriVignette),
}
export const GENERATOR_IDS = [
  'unity-xri', 'unity-editor-bridge', 'unity-udonsharp', 'urp-vr-shader',
  'openxr-cpp', 'blender-bridge', 'unreal-vr-bridge', 'vrchat-osc',
] as const satisfies readonly GeneratorId[]

export function generateCode(id: GeneratorId, options: GeneratorOptions = {}): GeneratedFile[] {
  switch (id) {
    case 'unity-xri': return options.xriVariant ? [xriFiles[options.xriVariant]] : Object.values(xriFiles)
    case 'unity-editor-bridge': return [file('VRForgeEditorBridge.cs', 'csharp', unityAudit)]
    case 'unity-udonsharp': return [file('ForgeSyncedToggle.cs', 'csharp', udon)]
    case 'urp-vr-shader': return [file('ForgeStereo.shader', 'hlsl', shader)]
    case 'openxr-cpp': return [file('action-map.json', 'json', JSON.stringify(actionMap, null, 2)), file('xr_frame_loop.cpp', 'cpp', openxr)]
    case 'blender-bridge': return [file('vr_forge_blender_bridge.py', 'python', blender)]
    case 'unreal-vr-bridge': {
      const script = file('vr_forge_ue_audit.py', 'python', unreal)
      return options.unrealTarget
        ? [script, file('DefaultEngine.ini', 'ini', unrealPresets[options.unrealTarget])]
        : [script, file('Quest/DefaultEngine.ini', 'ini', unrealPresets.quest), file('PCVR/DefaultEngine.ini', 'ini', unrealPresets.pcvr)]
    }
    case 'vrchat-osc': return oscFiles(options)
  }
}

interface GeneratorGuide {
  setupSteps: readonly string[]
  verificationSteps: readonly string[]
}

export const generatorGuides = {
  'unity-xri': {
    setupSteps: ['入力システムと XR Interaction Toolkit 3.x を設定し、XR Origin をシーンに追加します。', '選択した C# ファイルを Assets に置き、対象オブジェクトまたはカメラに追加して Inspector の参照を割り当てます。'],
    verificationSteps: ['Play Mode または実機で、つかむ・離す、物理ハンドの追従、移動時のビネットを対象スクリプトごとに確認します。'],
  },
  'unity-editor-bridge': {
    setupSteps: ['VRForgeEditorBridge.cs を Assets/Editor に置いてコンパイルします。'],
    verificationSteps: ['対象シーンを開き、Tools > VR Forge > Export Editor Audit で出力した JSON を Calculators で開きます。'],
  },
  'unity-udonsharp': {
    setupSteps: ['VRChat Worlds SDK のプロジェクトにスクリプトを追加し、UdonSharp Behaviour と同期対象を設定します。'],
    verificationSteps: ['Build & Test で 2 クライアントを開き、所有権の移動後もトグル状態が同期することを確認します。'],
  },
  'urp-vr-shader': {
    setupSteps: ['URP プロジェクトに ForgeStereo.shader を追加し、VR Forge/Stereo Unlit のマテリアルを割り当てます。'],
    verificationSteps: ['XR のシングルパス描画で左右眼に表示されることと、Shader Console にエラーがないことを確認します。'],
  },
  'openxr-cpp': {
    setupSteps: ['OpenXR SDK のヘッダーと Loader を既存の C++ プロジェクトに追加します。', '実装先のグラフィックス API の拡張とバインディングを使い、action-map.json のパスをアクション登録に反映します。'],
    verificationSteps: ['有効な OpenXR ランタイムでセッション状態遷移とフレームループを確認します。描画する場合は swapchain とコンポジション層を実装します。'],
  },
  'blender-bridge': {
    setupSteps: ['Blender のプリファレンスで Python ファイルをアドオンとしてインストールして有効にします。'],
    verificationSteps: ['File > Export > VR Forge Audit (.json) で出力し、Calculators で指標を確認します。'],
  },
  'unreal-vr-bridge': {
    setupSteps: ['Python Editor Script Plugin を有効にします。', '対象機種の INI の値を既存 Config/DefaultEngine.ini に統合し、プロジェクトを再起動します。'],
    verificationSteps: ['UE エディタで監査スクリプトを実行し、Saved/vr_forge_ue_audit.json を Calculators で開きます。'],
  },
  'vrchat-osc': {
    setupSteps: ['VRChat で OSC を有効にし、アバターのパラメータ名と受信ポートを生成設定に合わせます。', 'avatar-osc.json の仮 ID を対象の ID に更新し、必要な設定を既存のアバター設定へ統合します。'],
    verificationSteps: ['Python または Node.js 版の送信例を実行し、VRChat 側で対象パラメータが反応することを確認します。'],
  },
} satisfies Record<GeneratorId, GeneratorGuide>
