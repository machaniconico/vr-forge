import { quoteCSharp as quote } from './csharp'
import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'
import { gradeVrchatMetric, PHYSBONE_RANK_RULES, type VrchatRank } from './vrchatAvatarOptimizer'
import type { OscGimmickControl, OscGimmickPad } from './vrchatOscPad'

export type ContactShape = 'Sphere' | 'Capsule'
export type ContactReceiverType = 'Constant' | 'OnEnter' | 'Proximity'
export type ContactColliderShape = 'Sphere' | 'Capsule' | 'Plane'

export const VRCHAT_STANDARD_CONTACT_TAGS = [
  'Head', 'Hand', 'Finger', 'Foot', 'Ear', 'Mouth', 'Eye', 'Nose', 'Cheek', 'Neck',
  'Chest', 'Waist', 'Hips', 'Shoulder', 'UpperArm', 'LowerArm', 'UpperLeg', 'LowerLeg',
  'Torso', 'Arm', 'Leg', 'Wing', 'Tail', 'Hair', 'Ears', 'Face', 'Body',
  'HandL', 'HandR', 'FootL', 'FootR', 'IndexL', 'IndexR', 'MiddleL', 'MiddleR',
  'RingL', 'RingR', 'LittleL', 'LittleR', 'ThumbL', 'ThumbR',
] as const

export interface ContactPoint {
  x: number
  y: number
  z: number
}

export interface ContactReceiverSpec {
  id: string
  label: string
  paramName: string
  receiverType: ContactReceiverType
  shape: ContactShape
  targetPath: string
  collisionTags: string[]
  radius: number
  height: number
  position: ContactPoint
  rotation: ContactPoint
  minVelocity: number
  localOnly: boolean
  synced: boolean
}

export interface ContactSenderSpec {
  id: string
  label: string
  shape: ContactShape
  targetPath: string
  collisionTags: string[]
  radius: number
  height: number
  position: ContactPoint
  rotation: ContactPoint
  localOnly: boolean
}

export interface ContactColliderSpec {
  id: string
  label: string
  shape: ContactColliderShape
  targetPath: string
  radius: number
  height: number
  position: ContactPoint
  rotation: ContactPoint
  bonesAsSpheres: boolean
}

export interface ContactDesignSpec {
  avatarName: string
  useModularAvatar: boolean
  receivers: ContactReceiverSpec[]
  senders: ContactSenderSpec[]
  colliders: ContactColliderSpec[]
}

export interface ContactEvaluationReport {
  contactCount: number
  rankedContactCount: number
  receiverCount: number
  senderCount: number
  colliderCount: number
  syncedBits: number
  limitBits: number
  remainingBits: number
  pcRank: VrchatRank
  questRank: VrchatRank
  pcContactRank: VrchatRank
  pcColliderRank: VrchatRank
  questContactRank: VrchatRank
  questColliderRank: VrchatRank
  status: 'ok' | 'warn' | 'over'
  errors: string[]
  warnings: string[]
  notes: string[]
}

function point(x = 0, y = 0, z = 0): ContactPoint {
  return { x, y, z }
}

export const CONTACT_DESIGN_PRESETS: ContactDesignSpec[] = [
  {
    avatarName: 'なでなで＆ほっぺツン（定番）',
    useModularAvatar: true,
    receivers: [
      {
        id: 'headPat', label: 'なでなで', paramName: 'HeadPat', receiverType: 'Proximity',
        shape: 'Sphere', targetPath: 'Head', collisionTags: ['Head', 'Hand'],
        radius: 0.09, height: 0, position: point(), rotation: point(), minVelocity: 0,
        localOnly: false, synced: true,
      },
      {
        id: 'cheekPoke', label: 'ほっぺツン', paramName: 'CheekPoke', receiverType: 'OnEnter',
        shape: 'Sphere', targetPath: 'Head/Cheek_L', collisionTags: ['Cheek', 'Finger', 'Hand'],
        radius: 0.035, height: 0, position: point(), rotation: point(), minVelocity: 0,
        localOnly: false, synced: true,
      },
    ],
    senders: [
      {
        id: 'handSender', label: '手', shape: 'Sphere', targetPath: 'RightHand',
        collisionTags: ['Hand', 'Finger'], radius: 0.035, height: 0,
        position: point(), rotation: point(), localOnly: false,
      },
    ],
    colliders: [
      {
        id: 'headCollider', label: '頭コライダー', shape: 'Sphere', targetPath: 'Head',
        radius: 0.095, height: 0, position: point(), rotation: point(), bonesAsSpheres: false,
      },
    ],
  },
  {
    avatarName: 'ハイタッチ＆握手ギミック',
    useModularAvatar: true,
    receivers: [
      {
        id: 'highFive', label: 'ハイタッチ', paramName: 'HighFive', receiverType: 'OnEnter',
        shape: 'Capsule', targetPath: 'RightHand', collisionTags: ['Hand'],
        radius: 0.035, height: 0.08, position: point(), rotation: point(), minVelocity: 0.2,
        localOnly: false, synced: true,
      },
      {
        id: 'handshake', label: '握手', paramName: 'Handshake', receiverType: 'OnEnter',
        shape: 'Capsule', targetPath: 'LeftHand', collisionTags: ['Hand'],
        radius: 0.035, height: 0.08, position: point(), rotation: point(), minVelocity: 0.1,
        localOnly: false, synced: true,
      },
    ],
    senders: [
      {
        id: 'rightHandSender', label: '右手', shape: 'Capsule', targetPath: 'RightHand',
        collisionTags: ['Hand'], radius: 0.035, height: 0.08,
        position: point(), rotation: point(), localOnly: false,
      },
      {
        id: 'leftHandSender', label: '左手', shape: 'Capsule', targetPath: 'LeftHand',
        collisionTags: ['Hand'], radius: 0.035, height: 0.08,
        position: point(), rotation: point(), localOnly: false,
      },
    ],
    colliders: [
      {
        id: 'handColliderL', label: '左手コライダー', shape: 'Capsule', targetPath: 'LeftHand',
        radius: 0.03, height: 0.08, position: point(), rotation: point(), bonesAsSpheres: false,
      },
      {
        id: 'handColliderR', label: '右手コライダー', shape: 'Capsule', targetPath: 'RightHand',
        radius: 0.03, height: 0.08, position: point(), rotation: point(), bonesAsSpheres: false,
      },
    ],
  },
  {
    avatarName: 'Quest 軽量プリセット（Good 圏内）',
    useModularAvatar: false,
    receivers: [
      {
        id: 'questPoke', label: 'つつき', paramName: 'QuestPoke', receiverType: 'OnEnter',
        shape: 'Sphere', targetPath: 'Head', collisionTags: ['Head', 'Hand'],
        radius: 0.06, height: 0, position: point(), rotation: point(), minVelocity: 0,
        localOnly: false, synced: true,
      },
    ],
    senders: [
      {
        id: 'questHand', label: '手', shape: 'Sphere', targetPath: 'RightHand',
        collisionTags: ['Hand'], radius: 0.03, height: 0,
        position: point(), rotation: point(), localOnly: false,
      },
    ],
    colliders: [
      {
        id: 'questHead', label: '頭コライダー', shape: 'Sphere', targetPath: 'Head',
        radius: 0.09, height: 0, position: point(), rotation: point(), bonesAsSpheres: false,
      },
    ],
  },
]

const rankOrder: VrchatRank[] = ['Excellent', 'Good', 'Medium', 'Poor', 'Very Poor']
function harsher(a: VrchatRank, b: VrchatRank): VrchatRank {
  return rankOrder[Math.max(rankOrder.indexOf(a), rankOrder.indexOf(b))]
}

const limitBits = 256
const maxContacts = 256
const maxCollisionTags = 16
export const MAX_CONTACT_RADIUS = 3
const maxContactHeight = 6

function validFloat(value: number) {
  return Number.isFinite(value) && Math.abs(value) <= 3.4e38
}

function isSynced(receiver: ContactReceiverSpec) {
  return receiver.synced && !receiver.localOnly
}

export function evaluateContactDesign(spec: ContactDesignSpec): ContactEvaluationReport {
  const errors: string[] = []
  const warnings: string[] = []
  const names = new Set<string>()
  const { receivers, senders, colliders } = spec
  const contactCount = receivers.length + senders.length
  const rankedContactCount = receivers.filter(receiver => !receiver.localOnly).length
    + senders.filter(sender => !sender.localOnly).length
  const colliderCount = colliders.length

  if (!spec.avatarName.trim()) errors.push('アバター名を入力してください。')
  if (contactCount > maxContacts)
    errors.push(`Contact 総数が ${maxContacts} 件を超えています (${contactCount} 件)。`)

  function parameter(name: string, field: string) {
    if (!name) errors.push(field + ' の paramName を入力してください。')
    else if (/[\s\p{Cc}\p{Cf}]/u.test(name))
      errors.push(field + ' の paramName に空白・制御文字は使えません。')
    else if (names.has(name)) errors.push('paramName が重複しています: ' + name)
    names.add(name)
  }

  function geometry(item: ContactReceiverSpec | ContactSenderSpec | ContactColliderSpec, field: string) {
    const contact = 'collisionTags' in item
    if (item.shape !== 'Sphere' && item.shape !== 'Capsule' && (contact || item.shape !== 'Plane'))
      errors.push(field + ' の shape が無効です。')
    if (!validFloat(item.radius) || Math.fround(item.radius) <= 0 || (contact && item.radius > MAX_CONTACT_RADIUS))
      errors.push(field + (contact
        ? ` の radius は 0 より大きく ${MAX_CONTACT_RADIUS} m 以下にしてください。`
        : ' の radius は 0 より大きい C# float 範囲内の値にしてください。'))
    if (!validFloat(item.height) || (item.shape === 'Capsule' && item.height < 0))
      errors.push(field + ' の height は C# float 範囲内にし、Capsule では 0 以上にしてください。')
    else if (contact && item.shape === 'Capsule' && item.height > maxContactHeight)
      errors.push(field + ` の Capsule の height は ${maxContactHeight} m 以下にしてください。`)
    for (const key of ['position', 'rotation'] as const) {
      const { x, y, z } = item[key]
      if (![x, y, z].every(validFloat))
        errors.push(field + ' の ' + key + ' は各軸を C# float 範囲内にしてください。')
    }
  }

  function contactTags(collisionTags: string[], field: string) {
    if (!collisionTags.some(tag => tag.trim()))
      errors.push(field + ' の collisionTags を1つ以上指定してください。')
    if (collisionTags.length > maxCollisionTags)
      errors.push(field + ` の collisionTags は ${maxCollisionTags} 個以下にしてください。`)
  }

  receivers.forEach((receiver, i) => {
    const field = `Receiver ${i + 1}`
    parameter(receiver.paramName, field)
    contactTags(receiver.collisionTags, field)
    geometry(receiver, field)
    if (receiver.receiverType !== 'Constant' && receiver.receiverType !== 'OnEnter' && receiver.receiverType !== 'Proximity')
      errors.push(field + ' の receiverType が無効です。')
    if (!validFloat(receiver.minVelocity) || receiver.minVelocity < 0)
      errors.push(field + ' の minVelocity は 0 以上の C# float 範囲内の値にしてください。')
    if (receiver.localOnly && receiver.synced)
      warnings.push(field + ' は localOnly と synced が同時に有効です。localOnly のため他プレイヤーには同期されません。')
  })

  senders.forEach((sender, i) => {
    const field = `Sender ${i + 1}`
    contactTags(sender.collisionTags, field)
    geometry(sender, field)
  })
  colliders.forEach((collider, i) => geometry(collider, `Collider ${i + 1}`))

  const syncedBits = receivers.reduce((sum, receiver) => {
    if (!isSynced(receiver)) return sum
    return sum + (receiver.receiverType === 'Proximity' ? 8 : 1)
  }, 0)
  if (syncedBits > limitBits)
    errors.push(`同期パラメータが 256 bit を超えています (${syncedBits} / ${limitBits} bit)。`)

  const colliderLimits = PHYSBONE_RANK_RULES.physBoneColliders
  const pcContactRank = gradeVrchatMetric(rankedContactCount, [8, 16, 24, 32])
  const pcColliderRank = gradeVrchatMetric(colliderCount, colliderLimits.pc)
  const questContactRank = gradeVrchatMetric(rankedContactCount, [2, 4, 8, 16])
  const questColliderRank = gradeVrchatMetric(colliderCount, colliderLimits.quest)
  const pcRank = harsher(pcContactRank, pcColliderRank)
  const questRank = harsher(questContactRank, questColliderRank)
  const status: ContactEvaluationReport['status'] = syncedBits > limitBits ? 'over'
    : errors.length || warnings.length ? 'warn' : 'ok'
  const notes = [
    'Rank は Local Only の Receiver と Sender を除いた Contact 数と PhysBone Collider 数から推定します。',
    '同期ビットは Local Only が無効で同期が有効な Receiver を合算します（Constant / OnEnter = 1 bit、Proximity = 8 bit）。',
  ]

  return {
    contactCount, rankedContactCount, receiverCount: receivers.length, senderCount: senders.length, colliderCount,
    syncedBits, limitBits, remainingBits: limitBits - syncedBits,
    pcRank, questRank, pcContactRank, pcColliderRank, questContactRank, questColliderRank,
    status, errors, warnings, notes,
  }
}

const float = (value: number) => String(value) + 'f'
const vector = (p: ContactPoint) => `new Vector3(${float(p.x)}, ${float(p.y)}, ${float(p.z)})`
const bool = (value: boolean) => (value ? 'true' : 'false')

const maGuide = 'MA Parameters に Receiver のパラメータ名・型（Bool / Float）・Local Only を登録してください。Contact コンポーネントは対象ボーンに直接配置されます。'
const sdkGuide = 'Avatar Descriptor の Expressions → Parameters に Receiver のパラメータ（Bool / Float）を登録し、Contact コンポーネントの動作を Build & Test で確認してください。'

function modularAvatar(stem: string, receivers: ContactReceiverSpec[]) {
  const parameters = receivers.map(receiver => {
    const type = receiver.receiverType === 'Proximity' ? 'Float' : 'Bool'
    return `            AddParameter(list, itemType, ${quote(receiver.paramName)}, ${quote(type)}, 0f, false, ${bool(!isSynced(receiver))});`
  }).join('\n')
  return `
    static System.Type FindMA(string name)
    {
        foreach (var assembly in System.AppDomain.CurrentDomain.GetAssemblies()) {
            var type = assembly.GetType(name);
            if (type != null) return type;
        }
        return null;
    }

    static void Set(object target, string name, object value)
    {
        var field = target.GetType().GetField(name);
        if (field == null) throw new System.MissingFieldException(name);
        field.SetValue(target, field.FieldType.IsEnum ? System.Enum.Parse(field.FieldType, value.ToString()) : value);
    }

    static void AddParameter(System.Collections.IList list, System.Type itemType, string name, string syncType, float defaultValue, bool saved, bool localOnly)
    {
        var item = System.Activator.CreateInstance(itemType);
        Set(item, "nameOrPrefix", name);
        Set(item, "syncType", syncType);
        Set(item, "defaultValue", defaultValue);
        Set(item, "hasExplicitDefaultValue", true);
        Set(item, "saved", saved);
        Set(item, "localOnly", localOnly);
        list.Add(item);
    }

    static void InstallModularAvatar(Transform root)
    {
        var child = new GameObject(${quote(stem + '_MA_Contacts')});
        Undo.RegisterCreatedObjectUndo(child, "Install Contact Parameters");
        child.transform.SetParent(root, false);
        var config = FindMA("nadena.dev.modular_avatar.core.ModularAvatarParameters");
        const string manual = ${quote(maGuide + ' MA を使わない場合は ' + sdkGuide)};
        if (config == null) {
            Debug.LogWarning("Modular Avatar が見つかりません。MA 導入後、この子に " + manual, child);
            return;
        }
        try {
            var component = Undo.AddComponent(child, config);
            var field = config.GetField("parameters");
            var list = (System.Collections.IList)System.Activator.CreateInstance(field.FieldType);
            var itemType = field.FieldType.GetGenericArguments()[0];
${parameters}
            field.SetValue(component, list);
            foreach (var part in child.GetComponents<Component>()) EditorUtility.SetDirty(part);
        } catch (System.Exception e) {
            Debug.LogWarning(e.Message + " " + manual, child);
        }
    }
`
}

function setup(spec: ContactDesignSpec, stem: string) {
  const className = `VRForge_${stem}_ContactSetup`
  const lines: string[] = []
  for (const [i, receiver] of spec.receivers.entries()) {
    const tags = receiver.collisionTags.map(tag => quote(tag.trim())).filter(Boolean)
    lines.push(`        // ${quote(receiver.label || receiver.id)}`)
    lines.push(`        AddReceiver(root, ${quote(receiver.targetPath)}, ${quote(receiver.paramName)}, VRCContactReceiver.ReceiverType.${receiver.receiverType}, ContactBase.ShapeType.${receiver.shape}, ${float(receiver.radius)}, ${float(receiver.height)}, ${vector(receiver.position)}, ${vector(receiver.rotation)}, ${float(receiver.minVelocity)}, ${bool(receiver.localOnly)}, new[] { ${tags.join(', ')} });`)
    if (receiver.localOnly && receiver.synced)
      lines.push(`        Debug.LogWarning(${quote(`Receiver ${i + 1} (${receiver.paramName}) は localOnly と synced が両方有効です。`)});`)
  }
  for (const sender of spec.senders) {
    const tags = sender.collisionTags.map(tag => quote(tag.trim())).filter(Boolean)
    lines.push(`        // ${quote(sender.label || sender.id)}`)
    lines.push(`        AddSender(root, ${quote(sender.targetPath)}, ContactBase.ShapeType.${sender.shape}, ${float(sender.radius)}, ${float(sender.height)}, ${vector(sender.position)}, ${vector(sender.rotation)}, ${bool(sender.localOnly)}, new[] { ${tags.join(', ')} });`)
  }
  for (const collider of spec.colliders) {
    lines.push(`        // ${quote(collider.label || collider.id)}`)
    lines.push(`        AddCollider(root, ${quote(collider.targetPath)}, VRCPhysBoneColliderBase.ShapeType.${collider.shape}, ${float(collider.radius)}, ${float(collider.height)}, ${vector(collider.position)}, ${vector(collider.rotation)}, ${bool(collider.bonesAsSpheres)});`)
  }
  return `#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using VRC.Dynamics;
using VRC.SDK3.Dynamics.Contact.Components;
using VRC.SDK3.Dynamics.PhysBone.Components;

public static class ${className}
{
    [MenuItem("Tools/VR Forge/${stem}/Contact Setup")]
    public static void Setup()
    {
        var root = Selection.activeTransform;
        if (!root || EditorUtility.IsPersistent(root)) { Debug.LogError("シーンのアバターのルートを選択してください。"); return; }
        Undo.SetCurrentGroupName("VR Forge Contact Setup");
        int group = Undo.GetCurrentGroup();
        int created = 0;
${lines.join('\n')}${lines.length ? '\n' : ''}${spec.useModularAvatar ? '        InstallModularAvatar(root);\n' : '        Debug.Log(' + quote(sdkGuide) + ');\n'}        Undo.CollapseUndoOperations(group);
        EditorUtility.SetDirty(root.gameObject);
        Debug.Log("VR Forge: Contact Setup (" + created + " components)");
    }

    static Transform FindTarget(Transform root, string path)
    {
        if (string.IsNullOrEmpty(path)) return root;
        var found = root.Find(path);
        if (!found) Debug.LogWarning("対象パスが見つかりません: " + path + "（アバターのルートに配置します）", root);
        return found ? found : root;
    }

    static int AddReceiver(Transform root, string path, string parameter, VRCContactReceiver.ReceiverType receiverType,
        ContactBase.ShapeType shape, float radius, float height, Vector3 position, Vector3 rotation,
        float minVelocity, bool localOnly, string[] tags)
    {
        var target = FindTarget(root, path);
        var receiver = Undo.AddComponent<VRCContactReceiver>(target.gameObject);
        receiver.parameter = parameter;
        receiver.receiverType = receiverType;
        receiver.shape = shape;
        receiver.radius = radius;
        receiver.height = height;
        receiver.position = position;
        receiver.rotation = Quaternion.Euler(rotation);
        receiver.minVelocity = minVelocity;
        receiver.localOnly = localOnly;
        receiver.allowSelf = true;
        receiver.allowOthers = true;
        receiver.collisionTags.Clear();
        receiver.collisionTags.AddRange(tags);
        return 1;
    }

    static int AddSender(Transform root, string path, ContactBase.ShapeType shape, float radius, float height,
        Vector3 position, Vector3 rotation, bool localOnly, string[] tags)
    {
        var target = FindTarget(root, path);
        var sender = Undo.AddComponent<VRCContactSender>(target.gameObject);
        sender.shape = shape;
        sender.radius = radius;
        sender.height = height;
        sender.position = position;
        sender.rotation = Quaternion.Euler(rotation);
        sender.localOnly = localOnly;
        sender.collisionTags.Clear();
        sender.collisionTags.AddRange(tags);
        return 1;
    }

    static int AddCollider(Transform root, string path, VRCPhysBoneColliderBase.ShapeType shape,
        float radius, float height, Vector3 position, Vector3 rotation, bool bonesAsSpheres)
    {
        var target = FindTarget(root, path);
        var collider = Undo.AddComponent<VRCPhysBoneCollider>(target.gameObject);
        collider.shape = shape;
        collider.rootTransform = target;
        collider.radius = radius;
        collider.height = height;
        collider.position = position;
        collider.rotation = Quaternion.Euler(rotation);
        collider.bonesAsSpheres = bonesAsSpheres;
        return 1;
    }
${spec.useModularAvatar ? modularAvatar(stem, spec.receivers) : ''}}
#endif
`
}

export function generateContactDesignBundle(input: ContactDesignSpec): GeneratedFile[] {
  const report = evaluateContactDesign(input)
  if (report.errors.length || report.status === 'over')
    throw new RangeError(report.errors.join('\n') || '同期パラメータが 256 bit を超えています。')
  const stem = unityPackageStem(input.avatarName, 'Contacts')
  const manifest = {
    ...input,
    contactCount: report.contactCount,
    rankedContactCount: report.rankedContactCount,
    syncedBits: report.syncedBits,
    limitBits: report.limitBits,
    pcRank: report.pcRank,
    questRank: report.questRank,
  }
  const mode = input.useModularAvatar ? 'Modular Avatar' : 'SDK3 直接'
  const guide = `# VRChat Contact 設計（${mode}）

1. VCC で Avatars SDK を導入し、シーンを複製します。${input.useModularAvatar ? 'Modular Avatar も導入します。' : 'Modular Avatar を使わない場合は SDK3 のコンポーネントとパラメータを直接設定します。'}
2. 対象パスはアバター直下からの相対パスです。Receiver / Sender は Collision Tags を共有する組み合わせで反応します。代表的なタグは ${VRCHAT_STANDARD_CONTACT_TAGS.slice(0, 10).join(', ')} などです（大文字・小文字を区別します）。
3. パッケージをインポートするか、ZIP の中身を Editor フォルダーごと Assets に配置します。直接配置の場合は Unity の再コンパイルを待ちます。
4. Hierarchy でアバターのルートを選択し、Tools → VR Forge → ${stem} → Contact Setup を実行します。VRCContactReceiver / VRCContactSender / VRCPhysBoneCollider を対象ボーンに配置し、Shape・Radius・Height・Position・Rotation・Collision Tags を設定します。

## Modular Avatar で統合
${input.useModularAvatar
    ? `MA モードではアバター直下に ${stem}_MA_Contacts を作成し、MA Parameters に Receiver のパラメータ名・型（Bool / Float）・初期値・Saved・Local Only をリフレクションで登録します。Modular Avatar が未導入の場合は Console の案内に従い手動で設定してください。`
    : `SDK3 直接モードです。Avatar Descriptor の Expressions → Parameters に Receiver のパラメータ（Bool / Float）を登録します。MA Parameters を使う場合は名前・型・Local Only を同じ内容で登録してください。`}

## SDK3 直接設定・MA 未導入時
${sdkGuide} Contact コンポーネントは対象ボーンへ直接追加されるため、MA との二重登録に注意してください。

## Performance Rank と動作確認
このセットの Contact 総数は ${report.contactCount} 件（ランク対象 ${report.rankedContactCount} 件）、PhysBone Collider は ${report.colliderCount} 件です。推定ランクは PC ${report.pcRank} / Quest ${report.questRank}、同期量は ${report.syncedBits} / ${report.limitBits} bit（Receiver のみ）です。既存のパラメータと合算し、SDK の Build & Test で接触・Proximity・Local Only の挙動を確認してください。Quest では Contact と Collider の数を抑え、実機で負荷を確認します。
`
  return [
    { filename: `VRForge_${stem}_ContactSetup.cs`, language: 'csharp', content: setup(input, stem) },
    { filename: `${stem}_Contacts.json`, language: 'json', content: JSON.stringify(manifest, null, 2) },
    { filename: `README_${stem}_Contacts.md`, language: 'markdown', content: guide },
  ]
}

export function buildContactOscPad(spec: ContactDesignSpec): OscGimmickPad {
  const controls: OscGimmickControl[] = []
  for (const receiver of spec.receivers) {
    const paramName = receiver.paramName.trim()
    // Keep UTF-8 names literal so they match the avatar, excluding OSC patterns and path separators.
    if (!paramName || /[\s\p{Cc}\p{Cs}#*?\[\]{},/]/u.test(paramName)) continue
    const proximity = receiver.receiverType === 'Proximity'
    const paramType = proximity ? 'Float' : 'Bool'
    controls.push({
      id: receiver.id,
      menuLabel: receiver.label || paramName,
      paramName,
      kind: proximity ? 'radial' : 'toggle',
      paramType,
      optionCount: 2,
      defaultValue: 0,
      value: 0,
      synced: isSynced(receiver),
      address: '/avatar/parameters/' + paramName,
    })
  }
  return { avatarName: spec.avatarName, controls }
}
