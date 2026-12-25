import type { GeneratedFile } from './generators'
import { safeName } from './safeName'
import { clamp } from './spatialMath'
import { encodeRgbaToPng, generateWorldPbrSet, normalizeTextureInput, parseHexColor, rgbHex,
  type WorldPbrPattern } from './vrchatTextures'

export type AssetTarget = 'vrchat-udon' | 'unity-urp'
export type WorldGimmickKind = 'mirror-toggle' | 'synced-light' | 'audio-zone' | 'teleport-portal' | 'join-bell'
export interface WorldPackInput {
  name: string
  target: AssetTarget
  gimmick: WorldGimmickKind
  pbrPattern: WorldPbrPattern
  primaryHex: string
  secondaryHex: string
  accentHex: string
  repeat: number
  roughnessBase: number
  textureSize: 256 | 512
  emissionPulseHz: number
  synced: boolean
}

export const WORLD_PACK_PRESETS: WorldPackInput[] = [
  { name: 'Lounge Mirror', target: 'vrchat-udon', gimmick: 'mirror-toggle', pbrPattern: 'wood-planks',
    primaryHex: rgbHex(0xa76d46), secondaryHex: rgbHex(0x472e25), accentHex: rgbHex(0xe8bb83),
    repeat: 6, roughnessBase: 0.6, textureSize: 256, emissionPulseHz: 0, synced: false },
  { name: 'Club Light', target: 'vrchat-udon', gimmick: 'synced-light', pbrPattern: 'neon-panel',
    primaryHex: rgbHex(0x343949), secondaryHex: rgbHex(0x121322), accentHex: rgbHex(0x46fdf1),
    repeat: 4, roughnessBase: 0.32, textureSize: 512, emissionPulseHz: 1, synced: true },
  { name: 'Tea Room', target: 'unity-urp', gimmick: 'audio-zone', pbrPattern: 'tatami-grid',
    primaryHex: rgbHex(0xc0b479), secondaryHex: rgbHex(0x504520), accentHex: rgbHex(0x365542),
    repeat: 3, roughnessBase: 0.8, textureSize: 256, emissionPulseHz: 0, synced: false },
  { name: 'Transit Gate', target: 'unity-urp', gimmick: 'teleport-portal', pbrPattern: 'cyber-tile',
    primaryHex: rgbHex(0x573972), secondaryHex: rgbHex(0x281630), accentHex: rgbHex(0xfe76dd),
    repeat: 5, roughnessBase: 0.45, textureSize: 512, emissionPulseHz: 0.5, synced: false },
]

const instructions: Record<WorldGimmickKind, string> = {
  'mirror-toggle': 'Mirror に切り替える鏡の別オブジェクトを指定します。',
  'synced-light': 'Lamp に切り替える Light を指定します。',
  'audio-zone': 'Source に Play On Awake をオフにした AudioSource を指定し、Collider の Is Trigger をオンにします。',
  'teleport-portal': 'Destination に移動先の Transform を指定します。',
  'join-bell': 'Source にベルの AudioSource を指定します。Play On Awake はオフにします。',
}

function texture(t: WorldPackInput) {
  return { kind: 'world-pbr' as const, size: t.textureSize, pattern: t.pbrPattern, primaryHex: t.primaryHex,
    secondaryHex: t.secondaryHex, accentHex: t.accentHex, repeat: t.repeat, roughnessBase: t.roughnessBase }
}

export function normalizeWorldPackInput(input: WorldPackInput): WorldPackInput {
  const t = normalizeTextureInput(texture(input))
  if (t.kind !== 'world-pbr') throw new TypeError('Expected world-pbr')
  const target = input.target === 'unity-urp' ? input.target : 'vrchat-udon'
  const gimmick = typeof input.gimmick === 'string' && Object.hasOwn(instructions, input.gimmick)
    ? input.gimmick : 'mirror-toggle'
  return {
    name: (typeof input.name === 'string' && input.name.trim()) || 'World', target, gimmick,
    pbrPattern: ['cyber-tile', 'wood-planks', 'tatami-grid', 'neon-panel', 'concrete-panel'].includes(t.pattern)
      ? t.pattern : 'cyber-tile',
    primaryHex: t.primaryHex, secondaryHex: t.secondaryHex, accentHex: t.accentHex,
    repeat: t.repeat, roughnessBase: t.roughnessBase, textureSize: t.size === 512 ? 512 : 256,
    emissionPulseHz: Number.isFinite(input.emissionPulseHz) ? clamp(input.emissionPulseHz, 0, 10) : 0,
    synced: target === 'vrchat-udon' && input.synced === true && (gimmick === 'mirror-toggle' || gimmick === 'synced-light'),
  }
}

function shader(t: WorldPackInput, stem: string) {
  const urp = t.target === 'unity-urp'
  const sample = (name: string) => urp ? `SAMPLE_TEXTURE2D(${name}, sampler${name}, i.uv)` : `tex2D(${name}, i.uv)`
  const accent = parseHexColor(t.accentHex).map(c => (c / 255).toFixed(4)).join(',')
  return `Shader "VR Forge/${stem}_Stereo"
{
    Properties
    {
        _MainTex ("Albedo", 2D) = "white" {}
        [Normal] _NormalMap ("Normal", 2D) = "bump" {}
        _Roughness ("Roughness", 2D) = "gray" {}
        _EmissionColor ("Emission", Color) = (${accent},1)
        _PulseHz ("Pulse Hz", Range(0,10)) = ${t.emissionPulseHz}
    }
    SubShader
    {
        Tags { "RenderType"="Opaque" ${urp ? '"RenderPipeline"="UniversalPipeline"' : ''} }
        Pass
        {
            ${urp ? 'HLSLPROGRAM' : 'CGPROGRAM'}
            #pragma vertex vert
            #pragma fragment frag
            #pragma multi_compile_instancing
            #include "${urp ? 'Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl' : 'UnityCG.cginc'}"
            ${urp ? `TEXTURE2D(_MainTex); SAMPLER(sampler_MainTex);
            TEXTURE2D(_NormalMap); SAMPLER(sampler_NormalMap);
            TEXTURE2D(_Roughness); SAMPLER(sampler_Roughness);` : 'sampler2D _MainTex, _NormalMap, _Roughness;'}
            ${urp ? 'CBUFFER_START(UnityPerMaterial)' : ''}
            float4 _MainTex_ST, _EmissionColor;
            float _PulseHz;
            ${urp ? 'CBUFFER_END' : ''}
            struct Attributes {
                float4 vertex : POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };
            struct Varyings {
                float4 pos : SV_POSITION;
                float2 uv : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };
            Varyings vert(Attributes v) {
                UNITY_SETUP_INSTANCE_ID(v);
                Varyings o = (Varyings)0;
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(o);
                o.pos = ${urp ? 'TransformObjectToHClip(v.vertex.xyz)' : 'UnityObjectToClipPos(v.vertex)'};
                o.uv = TRANSFORM_TEX(v.uv, _MainTex);
                return o;
            }
            half4 frag(Varyings i) : SV_Target {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(i);
                half3 baseColor = ${sample('_MainTex')}.rgb;
                half3 n = UnpackNormal(${sample('_NormalMap')});
                half rough = ${sample('_Roughness')}.r;
                half light = saturate(dot(n, normalize(float3(0.4,0.5,1))));
                half pulse = 0.5 + 0.5 * sin(_Time.y * 6.283185 * _PulseHz);
                return half4(baseColor * (0.3 + light * 0.8 + _EmissionColor.rgb * pulse * (1 - rough)), 1);
            }
            ${urp ? 'ENDHLSL' : 'ENDCG'}
        }
    }
}
`
}

function gimmickScript(t: WorldPackInput, stem: string) {
  const udon = t.target === 'vrchat-udon'
  const mirror = t.gimmick === 'mirror-toggle'
  const toggle = mirror || t.gimmick === 'synced-light'
  const fields = toggle ? `${mirror ? 'public GameObject mirror;' : 'public Light lamp;'}
    ${t.synced ? '[UdonSynced] ' : ''}public bool isOn;
    private void ApplyState() { ${mirror ? 'if (mirror != null) mirror.SetActive(isOn);' : 'if (lamp != null) lamp.enabled = isOn;'} }
    private void Start() { ApplyState(); }${t.synced ? '\n    public override void OnDeserialization() { ApplyState(); }' : ''}`
    : t.gimmick === 'teleport-portal' ? `public Transform destination;${udon ? '' : '\n    public Transform xrOrigin;'}`
    : 'public AudioSource source;'
  let action: string
  let events = ''
  switch (t.gimmick) {
    case 'mirror-toggle':
    case 'synced-light':
      action = `${t.synced ? 'if (!Networking.IsOwner(gameObject)) Networking.SetOwner(Networking.LocalPlayer, gameObject);\n        ' : ''}isOn = !isOn;
        ApplyState();${t.synced ? '\n        RequestSerialization();' : ''}`
      break
    case 'teleport-portal':
      action = udon ? 'if (destination != null) Networking.LocalPlayer.TeleportTo(destination.position, destination.rotation);'
        : 'if (destination != null && xrOrigin != null) xrOrigin.SetPositionAndRotation(destination.position, destination.rotation);'
      break
    case 'join-bell':
      action = 'if (source != null) source.Play();'
      events = udon ? 'public override void OnPlayerJoined(VRCPlayerApi player) { Interact(); }'
        : 'private void Start() { Ring(); }\n    public void Ring() { if (source != null) source.Play(); }'
      if (!udon) action = 'Ring();'
      break
    case 'audio-zone':
      action = 'if (source != null) { if (source.isPlaying) source.Stop(); else source.Play(); }'
      events = udon ? `public override void OnPlayerTriggerEnter(VRCPlayerApi player) { if (player.isLocal && source != null) source.Play(); }
    public override void OnPlayerTriggerExit(VRCPlayerApi player) { if (player.isLocal && source != null) source.Stop(); }`
        : `public Collider player;
    private void OnTriggerEnter(Collider other) { if (other == player && source != null) source.Play(); }
    private void OnTriggerExit(Collider other) { if (other == player && source != null) source.Stop(); }`
  }
  return `using UnityEngine;
${udon ? `using UdonSharp;
using VRC.SDKBase;

[UdonBehaviourSyncMode(BehaviourSyncMode.${t.synced ? 'Manual' : 'None'})]` : `using UnityEngine.XR.Interaction.Toolkit;
using UnityEngine.XR.Interaction.Toolkit.Interactables;

[RequireComponent(typeof(XRSimpleInteractable))]`}
public class ${stem}_Gimmick : ${udon ? 'UdonSharpBehaviour' : 'MonoBehaviour'}
{
    ${fields}
    ${events}
    ${udon ? 'public override void Interact()' : `private void OnEnable() { GetComponent<XRSimpleInteractable>().selectEntered.AddListener(HandleSelect); }
    private void OnDisable() { GetComponent<XRSimpleInteractable>().selectEntered.RemoveListener(HandleSelect); }
    private void HandleSelect(SelectEnterEventArgs args)`}
    {
        ${action}
    }
}
`
}

function importer(stem: string) {
  return `#if UNITY_EDITOR
using UnityEditor;

public class ${stem}_Import : AssetPostprocessor
{
    private void OnPreprocessTexture()
    {
        string file = System.IO.Path.GetFileName(assetPath);
        if (file != "${stem}_normal.png" && file != "${stem}_roughness.png" && file != "${stem}_albedo.png") return;
        var texture = (TextureImporter)assetImporter;
        if (file.EndsWith("_normal.png")) texture.textureType = TextureImporterType.NormalMap;
        if (file.EndsWith("_roughness.png")) texture.sRGBTexture = false;
        var android = texture.GetPlatformTextureSettings("Android");
        android.name = "Android";
        android.overridden = true;
        android.format = TextureImporterFormat.ASTC_6x6;
        texture.SetPlatformTextureSettings(android);
    }
}
#endif
`
}

export function previewWorldPackFiles(input: WorldPackInput) {
  const t = normalizeWorldPackInput(input)
  const stem = safeName(t.name).slice(0, 64 - '_roughness.png'.length)
  const udon = t.target === 'vrchat-udon'
  const readme = `# ${stem} / ${udon ? 'VRChat SDK3' : 'Unity 6 URP'}

1. ${udon ? 'VCC で Worlds SDK と UdonSharp を含む Built-in プロジェクトを開きます。' : 'XR Interaction Toolkit 3.x を導入し、XR Origin と XR Interaction Manager を配置します。'}
2. ${stem}_Import.cs を Assets/Editor に置き、コンパイル後に PNG、シェーダー、Gimmick を Assets に入れます。先に入れた PNG は Reimport してください。
3. マテリアルで VR Forge/${stem}_Stereo を選び、Albedo、Normal、Roughness に同名の PNG を割り当てます。Single Pass Instanced で両眼を確認します。
4. Collider のあるオブジェクトに ${stem}_Gimmick を追加します。${instructions[t.gimmick]}
${udon ? (t.synced ? '操作時に所有権を取得して状態を同期します。' : '操作はローカルです。') : 'XRSimpleInteractable の Select で操作します。ネットワーク同期は含みません。'}
${!udon && t.gimmick === 'audio-zone' ? 'Player にプレイヤーの Collider を指定し、トリガー側にキネマティックな Rigidbody を追加します。' : ''}
${!udon && t.gimmick === 'teleport-portal' ? 'Xr Origin にリグのルートを指定します。' : ''}
${!udon && t.gimmick === 'join-bell' ? '開始時に鳴ります。参加イベントがある場合は Ring() を接続します。' : ''}
`
  const textFiles: GeneratedFile[] = [
    { filename: stem + '_Stereo.shader', language: 'shaderlab', content: shader(t, stem) },
    { filename: stem + '_Gimmick.cs', language: 'csharp', content: gimmickScript(t, stem) },
    { filename: stem + '_Import.cs', language: 'csharp', content: importer(stem) },
    { filename: 'README_World_Pack.md', language: 'markdown', content: readme },
  ]
  return { stem, textFiles, textureInput: texture(t) }
}

export function generateWorldPackFiles(input: WorldPackInput) {
  const { stem, textFiles, textureInput } = previewWorldPackFiles(input)
  const binaryFiles = Object.entries(generateWorldPbrSet(textureInput)).map(([key, image]) => ({
    filename: stem + '_' + key + '.png', bytes: encodeRgbaToPng(image.width, image.height, image.rgba),
  }))
  return { stem, textFiles, binaryFiles }
}
