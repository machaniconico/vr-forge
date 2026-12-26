import type { GeneratedFile } from './generators'
import { EDITOR_SCRIPT_RE } from './unityDirectDeploy'
import { unityPackageStem } from './unityPackage'

export type UdonTemplateId = 'mirror-toggle' | 'teleport-pad' | 'synced-pickup' | 'master-lock' | 'join-board' | 'bgm-toggle'
export type UdonSyncMode = 'none' | 'manual'
export interface UdonSharpInput {
  template: UdonTemplateId
  gimmickName: string
  syncMode: UdonSyncMode
  interactionText: string
  defaultOn: boolean
  highQuality: boolean
  cooldownSeconds: number
  allowedDisplayNames: string[]
  maxLines: number
  message: string
  volume: number
  volumeStep: number
}
export interface UdonDiagnostics {
  syncMode: UdonSyncMode
  estimatedSyncBytes: number
  questCompatible: boolean
  warnings: string[]
  notes: string[]
}
export interface UdonBundle {
  stem: string
  className: string
  files: GeneratedFile[]
  diagnostics: UdonDiagnostics
}

const mirror: UdonSharpInput = {
  template: 'mirror-toggle', gimmickName: 'MirrorToggle', syncMode: 'none', interactionText: '鏡を切り替える',
  defaultOn: false, highQuality: true, cooldownSeconds: 2, allowedDisplayNames: [],
  maxLines: 10, message: '入退室履歴', volume: 0.5, volumeStep: 0.1,
}
export const UDON_PRESETS: UdonSharpInput[] = [
  mirror,
  { ...mirror, template: 'teleport-pad', gimmickName: 'TeleportPad', interactionText: '移動する' },
  { ...mirror, template: 'synced-pickup', gimmickName: 'SyncedPickup', syncMode: 'manual', interactionText: '元の位置に戻す' },
  { ...mirror, template: 'master-lock', gimmickName: 'MasterLock', syncMode: 'manual', interactionText: '施錠・解錠', defaultOn: true },
  { ...mirror, template: 'join-board', gimmickName: 'JoinBoard', interactionText: '' },
  { ...mirror, template: 'bgm-toggle', gimmickName: 'BgmToggle', interactionText: 'BGM を切り替える', defaultOn: true },
]

export function normalizeUdonInput(input: UdonSharpInput): UdonSharpInput {
  const p = UDON_PRESETS.find(p => p.template === input.template) ?? mirror
  const bound = (value: number, fallback: number, max = 1, min = 0) =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
  return {
    template: p.template, gimmickName: input.gimmickName.trim() || p.gimmickName,
    syncMode: input.syncMode === 'manual' ? 'manual' : 'none',
    interactionText: input.interactionText, message: input.message,
    defaultOn: input.defaultOn === true, highQuality: input.highQuality === true,
    cooldownSeconds: bound(input.cooldownSeconds, p.cooldownSeconds, 60),
    allowedDisplayNames: input.allowedDisplayNames.map(s => s.trim()).filter(Boolean),
    maxLines: Math.round(bound(input.maxLines, p.maxLines, 30, 3)),
    volume: bound(input.volume, p.volume), volumeStep: bound(input.volumeStep, p.volumeStep),
  }
}

export function evaluateUdonDiagnostics(input: UdonSharpInput): UdonDiagnostics {
  const { template, syncMode: requested, highQuality } = normalizeUdonInput(input)
  const syncMode = template === 'synced-pickup' || template === 'master-lock' ? 'manual'
    : template === 'join-board' || template === 'teleport-pad' ? 'none' : requested
  const warnings: string[] = []
  if (syncMode !== requested) warnings.push(syncMode === 'manual' ? 'この機能は Manual 同期が必須です。自動で切り替えました。' : 'この機能はローカル専用です。同期を無効にしました。')
  if (template === 'mirror-toggle' && highQuality) warnings.push('Quest では High の描画負荷が高いため、Low のみを推奨します。')
  if (template === 'master-lock') warnings.push('インスタンスマスターの交代で操作権限が変わります。表示名による制限は認証には使えません。')
  const estimatedSyncBytes = syncMode === 'none' ? 0 : template === 'synced-pickup' ? 28
    : template === 'master-lock' ? 1 : template === 'bgm-toggle' ? 5 : 4
  const notes = ['Quest 実機で描画・音声の負荷を確認してください。']
  if (syncMode === 'manual') notes.push('推定値は同期変数のみで、通信ヘッダーを除きます。')
  return { syncMode, estimatedSyncBytes, questCompatible: true, warnings, notes }
}

// Prefix also prevents collisions with Unity types, generated members and C# keywords.
function identifier(stem: string) {
  return 'VRF_' + stem + (EDITOR_SCRIPT_RE.test('VRF_' + stem + '.cs') ? '_Runtime' : '')
}

function literal(text: string) {
  return JSON.stringify(text).replace(/[\u007f-\u009f\u2028\u2029]/g,
    c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

const local = `VRCPlayerApi player = Networking.LocalPlayer;
        if (!Utilities.IsValid(player)) return;`
const own = `if (!Networking.IsOwner(gameObject)) Networking.SetOwner(player, gameObject);
        if (!Networking.IsOwner(gameObject)) return;`

function toggle(p: UdonSharpInput, manual: boolean) {
  const sync = manual ? '[UdonSynced] ' : ''
  const fields = p.template === 'mirror-toggle' ? `public GameObject mirrorLow;
    ${p.highQuality ? 'public GameObject mirrorHigh;\n    ' : ''}${sync}private int state = ${p.defaultOn ? 1 : 0};`
    : p.template === 'master-lock' ? `public GameObject targetDoor;
    private string[] allowedDisplayNames = new string[] { ${p.allowedDisplayNames.map(literal).join(', ')} };
    ${sync}private bool locked = ${p.defaultOn};`
    : `public AudioSource bgm;
    ${sync}private bool muted = ${!p.defaultOn};
    ${sync}private float volume = ${p.volume}f;`
  const access = p.template === 'master-lock' ? `
        bool allowed = Networking.IsMaster;
        for (int i = 0; i < allowedDisplayNames.Length; i++)
            if (player.displayName == allowedDisplayNames[i]) allowed = true;
        if (!allowed) return;` : ''
  const update = p.template === 'mirror-toggle' ? `state = (state + 1) % ${p.highQuality ? 3 : 2};`
    : p.template === 'master-lock' ? 'locked = !locked;' : 'muted = !muted;'
  const apply = p.template === 'mirror-toggle' ? `if (Utilities.IsValid(mirrorLow)) mirrorLow.SetActive(state == 1);${p.highQuality ? `
        if (Utilities.IsValid(mirrorHigh)) mirrorHigh.SetActive(state == 2);` : ''}`
    : p.template === 'master-lock' ? 'if (Utilities.IsValid(targetDoor)) targetDoor.SetActive(locked);'
    : `if (!Utilities.IsValid(bgm)) return;
        bgm.volume = volume;
        bgm.mute = muted;`
  const begin = local + access + (manual ? '\n        ' + own : '')
  const commit = 'Apply();' + (manual ? '\n        RequestSerialization();' : '')
  return `${fields}

    private void Start()
    {
        InteractionText = ${literal(p.interactionText)};
        Apply();
    }

    public override void Interact()
    {
        ${begin}
        ${update}
        ${commit}
    }
${p.template === 'bgm-toggle' ? `
    public void StepVolume()
    {
        ${begin}
        volume = volume >= 1f ? 0f : Mathf.Clamp01(volume + ${p.volumeStep}f);
        ${commit}
    }
` : ''}${manual ? `
    public override void OnDeserialization() { Apply(); }
` : ''}
    private void Apply()
    {
        ${apply}
    }`
}

function behaviour(p: UdonSharpInput, manual: boolean, name: string) {
  switch (p.template) {
    case 'teleport-pad': return `public Transform destination;
    public AudioSource cue;
    private float nextUse;

    private void Start() { InteractionText = ${literal(p.interactionText)}; }

    public override void Interact()
    {
        ${local}
        if (!Utilities.IsValid(destination) || Time.time < nextUse) return;
        nextUse = Time.time + ${p.cooldownSeconds}f;
        player.TeleportTo(destination.position, destination.rotation,
            VRC_SceneDescriptor.SpawnOrientation.AlignPlayerWithSpawnPoint, false);
        if (Utilities.IsValid(cue)) cue.Play();
    }`
    case 'join-board': return `public UnityEngine.UI.Text board;
    public AudioSource chime;
    private string[] lines = new string[${p.maxLines}];
    private int next;
    private int count;

    public override void OnPlayerJoined(VRCPlayerApi player)
    {
        if (!Utilities.IsValid(player)) return;
        Append("+ " + player.displayName);
        if (Utilities.IsValid(chime)) chime.Play();
    }

    public override void OnPlayerLeft(VRCPlayerApi player)
    {
        if (Utilities.IsValid(player)) Append("- " + player.displayName);
    }

    private void Append(string line)
    {
        lines[next] = line;
        next = (next + 1) % lines.Length;
        count = Mathf.Min(count + 1, lines.Length);
        if (!Utilities.IsValid(board)) return;
        string result = ${literal(p.message)};
        for (int i = 0; i < count; i++)
            result += "\\n" + lines[(next + lines.Length - count + i) % lines.Length];
        board.supportRichText = false;
        board.text = result;
    }`
    case 'synced-pickup': return `public ${name} pickupController;
    public VRC.SDK3.Components.VRCPickup pickup;
    private Vector3 initialPosition;
    private Quaternion initialRotation;
    [UdonSynced] private Vector3 position;
    [UdonSynced] private Quaternion rotation;
    private float nextSend;

    private void Start()
    {
        InteractionText = ${literal(p.interactionText)};
        initialPosition = transform.localPosition;
        initialRotation = transform.localRotation;
        position = initialPosition;
        rotation = initialRotation;
    }

    public override void Interact()
    {
        ${local}
        if (Utilities.IsValid(pickup) && pickup.IsHeld) return;
        if (Utilities.IsValid(pickupController))
        {
            pickupController.SendCustomNetworkEvent(NetworkEventTarget.Owner, nameof(ResetPickup));
            return;
        }
        if (Networking.IsOwner(gameObject)) ResetPickup();
        else SendCustomNetworkEvent(NetworkEventTarget.Owner, nameof(ResetPickup));
    }

    public override void OnPickup()
    {
        ${local}
        ${own}
        PublishPose();
    }

    private void Update()
    {
        if (!Utilities.IsValid(pickup) || !pickup.IsHeld || Time.time < nextSend || !Networking.IsOwner(gameObject)) return;
        nextSend = Time.time + 0.2f;
        PublishPose();
    }

    public override void OnDrop()
    {
        if (Networking.IsOwner(gameObject)) PublishPose();
    }

    [NetworkCallable(3)]
    public void ResetPickup()
    {
        if (!Networking.IsOwner(gameObject) || !Utilities.IsValid(pickup)) return;
        if (pickup.IsHeld) pickup.Drop();
        transform.localPosition = initialPosition;
        transform.localRotation = initialRotation;
        PublishPose();
    }

    private void PublishPose()
    {
        position = transform.localPosition;
        rotation = transform.localRotation;
        RequestSerialization();
    }

    public override void OnDeserialization()
    {
        if (!Utilities.IsValid(pickup) || Networking.IsOwner(gameObject)) return;
        transform.localPosition = position;
        transform.localRotation = rotation;
    }`
    default: return toggle(p, manual)
  }
}

function scene(p: UdonSharpInput) {
  switch (p.template) {
    case 'mirror-toggle': return {
      setup: `Child(target, "MirrorLow");${p.highQuality ? '\n        Child(target, "MirrorHigh");' : ''}`,
      wiring: `mirrorLow${p.highQuality ? ' と mirrorHigh' : ''} に各画質のミラーを割り当て、VRC Mirror Reflection を設定します。`,
      test: p.highQuality ? 'Off / Low / High の順に切り替わる' : '鏡の表示と非表示が切り替わる',
    }
    case 'teleport-pad': return {
      setup: 'target.transform.localPosition = Vector3.forward * 3f;',
      wiring: 'destination に Target を割り当て、移動先と向きを調整します。cue に効果音用 AudioSource を任意で指定します。',
      test: `移動後 ${p.cooldownSeconds} 秒間は再移動できない`,
    }
    case 'synced-pickup': return {
      setup: `target.AddComponent<BoxCollider>();
        target.AddComponent<Rigidbody>().isKinematic = true;`,
      wiring: 'Target にメッシュと VRC Pickup を追加し、Target の Udon Behaviour に同じ Program Asset を設定します。Target 側の pickup に VRC Pickup を指定し、掴む操作とは別のリセット用 Button の pickupController に Target の U# を割り当てます。VRC Object Sync は併用しません。',
      test: '掴んで離した位置と、別の参加者が Button を押した後の初期位置・回転が一致する',
    }
    case 'master-lock': return {
      setup: 'target.AddComponent<BoxCollider>();',
      wiring: 'targetDoor に扉のメッシュと Collider を持つ Target を指定します。施錠時に有効になります。',
      test: 'マスターと許可した表示名の参加者だけが扉を切り替えられる',
    }
    case 'join-board': return {
      setup: `button.GetComponent<BoxCollider>().enabled = false;
        button.GetComponent<MeshRenderer>().enabled = false;
        target.AddComponent<Canvas>().renderMode = RenderMode.WorldSpace;
        target.transform.localScale = new Vector3(0.01f, 0.01f, 0.01f);`,
      wiring: 'Target の Canvas に Legacy Text を作成し、board に割り当てます。chime に入室音用 AudioSource を任意で指定します。',
      test: `入退室の記録が古い順に最大 ${p.maxLines} 行表示される`,
    }
    case 'bgm-toggle': return {
      setup: 'target.AddComponent<AudioSource>().loop = true;',
      wiring: 'Target の AudioSource にクリップを指定し、Play On Awake を有効にして bgm に割り当てます。音量ボタンから SendCustomEvent で StepVolume を呼び出します。',
      test: '消音と解除が切り替わり、StepVolume で音量が変わる',
    }
  }
}

export function generateUdonSharpBundle(input: UdonSharpInput): UdonBundle {
  const p = normalizeUdonInput(input)
  const diagnostics = evaluateUdonDiagnostics(p)
  const manual = diagnostics.syncMode === 'manual'
  const stem = unityPackageStem(p.gimmickName)
  const className = identifier(stem)
  const runtime = `using UdonSharp;
using UnityEngine;
using VRC.SDKBase;
${p.template === 'synced-pickup' ? 'using VRC.Udon.Common.Interfaces;\nusing VRC.SDK3.UdonNetworkCalling;\n' : ''}
[UdonBehaviourSyncMode(BehaviourSyncMode.${manual ? 'Manual' : 'None'})]
public class ${className} : UdonSharpBehaviour
{
    ${behaviour(p, manual, className)}
}
`
  const { setup, wiring, test } = scene(p)
  const programWiring = `Project で右クリック → Create → VRChat → Udon → Udon Program Asset / U# Program Asset から UdonSharpProgramAsset を作成します。Source Script に ${className}.cs を割り当て、Button の Udon Behaviour の Program Source に作成したアセットを設定します。`
  const menu = 'VRForge/UdonSharp/Create ' + className
  const editor = `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class ${className}_UdonSetupEditor
{
    private static GameObject Child(GameObject root, string label)
    {
        GameObject child = new GameObject(label);
        child.transform.SetParent(root.transform, false);
        return child;
    }

    [MenuItem("${menu}")]
    public static void Create()
    {
        GameObject root = new GameObject("${className}");
        GameObject button = GameObject.CreatePrimitive(PrimitiveType.Cube);
        button.name = "Button";
        button.transform.SetParent(root.transform, false);
        button.transform.localPosition = new Vector3(0f, 1f, 0f);
        button.transform.localScale = Vector3.one * 0.25f;
        button.GetComponent<BoxCollider>().isTrigger = true;
        GameObject target = Child(root, "Target");
        target.transform.localPosition = new Vector3(1f, 1f, 0f);
        ${setup}
        Undo.RegisterCreatedObjectUndo(root, "Create ${className}");
        Selection.activeGameObject = button;
        Debug.Log(${literal(programWiring + wiring)}, button);
    }
}
#endif
`
  const guide = `# ${className} の設定

1. VCC の Worlds SDK と UdonSharp が入ったプロジェクトに unitypackage をインポートするか、直接配置します。ZIP の場合は Assets/VRForge/UdonSharp/${stem}/ に Editor フォルダーごと展開します。
2. コンパイル後、Unity の ${menu} を実行します。

## Inspector チェックリスト

- [ ] ${programWiring}${p.template === 'join-board' ? '入退室イベント専用のため Button は非表示です。' : 'Button の位置と Collider のサイズを調整します。'}
- [ ] ${wiring}
- [ ] Sync mode は ${diagnostics.syncMode} です。推定同期量は ${diagnostics.estimatedSyncBytes} B です。

## 動作確認

Build & Test で 2 人が参加し、${test}ことを確認します。
${manual ? '途中参加者にも現在の状態が反映されることを確認します。' : '各クライアントで独立して動作することを確認します。'}

## Quest と同期の注意点

${[...diagnostics.warnings, ...diagnostics.notes].map(note => '- ' + note).join('\n')}
`
  const files: GeneratedFile[] = [
    { filename: className + '.cs', language: 'csharp', content: runtime },
    { filename: stem + '_UdonSetupEditor.cs', language: 'csharp', content: editor },
    { filename: stem + '_UdonGuide.md', language: 'markdown', content: guide },
    { filename: stem + '_UdonConfig.json', language: 'json', content: JSON.stringify({ input: p, diagnostics }, null, 2) },
  ]
  return { stem, className, diagnostics, files }
}
