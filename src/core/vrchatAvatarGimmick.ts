import type { GeneratedFile } from './generators'
import { safeName } from './safeName'

export type GimmickParamType = 'Bool' | 'Int' | 'Float'
export interface AvatarGimmickItem {
  id: string
  name: string
  paramName: string
  paramType: GimmickParamType
  kind: 'toggle' | 'radial' | 'outfit-swap'
  defaultValue: number
  saved: boolean
  synced: boolean
  targetPath: string
  menuLabel: string
  optionCount?: number
}
export type PhysBonePresetId = 'hair' | 'ears' | 'tail' | 'skirt' | 'ribbon'
export interface PhysBoneConfig {
  id: string
  preset: PhysBonePresetId
  rootTransformName: string
  pull: number
  spring: number
  stiffness: number
  immobility: number
  gravity: number
  radius: number
  limitAngle: number
}
export interface AvatarGimmickSpec {
  avatarName: string
  useModularAvatar: boolean
  items: AvatarGimmickItem[]
  physBones: PhysBoneConfig[]
}

function toggle(paramName: string, name: string, targetPath: string): AvatarGimmickItem {
  return { id: paramName, name, paramName, paramType: 'Bool', kind: 'toggle', defaultValue: 0,
    saved: true, synced: true, targetPath, menuLabel: name }
}
export const AVATAR_GIMMICK_PRESETS: AvatarGimmickSpec[] = [
  {
    avatarName: '衣装・小物トグル + 髪揺れ', useModularAvatar: true,
    items: [
      { ...toggle('Wardrobe', '衣装', 'Outfits'), kind: 'outfit-swap', paramType: 'Int', optionCount: 3 },
      toggle('Glasses', 'メガネ', 'Accessories/Glasses'),
    ],
    physBones: [{ id: 'hair', preset: 'hair', rootTransformName: 'HairRoot', pull: 0.24, spring: 0.45,
      stiffness: 0.18, immobility: 0.12, gravity: 0.15, radius: 0.025, limitAngle: 45 }],
  },
  {
    avatarName: '発光ラジアル + 尻尾/耳 PhysBone', useModularAvatar: true,
    items: [{ ...toggle('Glow', '発光', 'Body'), kind: 'radial', paramType: 'Float', defaultValue: 0.5 }],
    physBones: [
      { id: 'tail', preset: 'tail', rootTransformName: 'Tail', pull: 0.38, spring: 0.55,
        stiffness: 0.35, immobility: 0.2, gravity: 0.08, radius: 0.05, limitAngle: 55 },
      { id: 'ears', preset: 'ears', rootTransformName: 'Ears', pull: 0.55, spring: 0.32,
        stiffness: 0.5, immobility: 0.1, gravity: 0, radius: 0.03, limitAngle: 25 },
    ],
  },
  {
    avatarName: 'Quest 軽量トグル最小構成', useModularAvatar: false,
    items: [toggle('Hat', '帽子', 'Hat')], physBones: [],
  },
]

const limitBits = 256
export function evaluateAvatarGimmick(spec: AvatarGimmickSpec) {
  const errors: string[] = []
  const names = new Set<string>()
  let syncedBits = 0
  let controls = 0
  for (const item of spec.items) {
    const { paramName, paramType, defaultValue, kind, optionCount = 2 } = item
    if (item.synced) syncedBits += paramType === 'Bool' ? 1 : 8
    if (!paramName || /[\s\p{Cc}]/u.test(paramName)) errors.push(`無効なパラメータ名: ${paramName}`)
    if (names.has(paramName)) errors.push(`パラメータ名が重複しています: ${paramName}`)
    names.add(paramName)
    const expected = { toggle: 'Bool', radial: 'Float', 'outfit-swap': 'Int' }[kind]
    if (paramType !== expected) errors.push(`${paramName}: ${kind} には ${expected} が必要です`)
    if (kind === 'outfit-swap' && (!Number.isInteger(optionCount) || optionCount < 2 || optionCount > 256))
      errors.push(`${paramName}: 衣装数は 2〜256 です`)
    if (!Number.isFinite(defaultValue) || defaultValue < 0 || defaultValue > (kind === 'outfit-swap' ? optionCount - 1 : 1)
      || (kind !== 'radial' && !Number.isInteger(defaultValue))) errors.push(`${paramName}: 初期値が無効です`)
    if (!item.targetPath.trim()) errors.push(`${paramName}: 対象パスが空です`)
    controls += kind === 'outfit-swap' ? optionCount - 1 : 1
  }
  for (const bone of spec.physBones) {
    if (!bone.rootTransformName.trim() || ![bone.pull, bone.spring, bone.stiffness, bone.immobility,
      bone.gravity, bone.radius, bone.limitAngle].every(Number.isFinite)) errors.push(`${bone.id}: PhysBone 設定が無効です`)
  }
  const notes = [
    `Quest: PhysBone ${spec.physBones.length} 件。対象 Transform と Collider を減らし、Android ビルドで確認してください。`,
    'PC: 非表示の衣装も含め、メッシュ・マテリアル数と PhysBone の負荷を確認してください。',
  ]
  if (controls > 8) notes.push('メニューを複数ページに分割します。')
  // Reserve 32 bits of headroom as an advisory threshold for other assets.
  const status: 'ok' | 'warn' | 'over' = syncedBits > limitBits ? 'over' :
    errors.length || syncedBits >= 224 ? 'warn' : 'ok'
  return { syncedBits, limitBits, remainingBits: limitBits - syncedBits, status, errors, notes }
}

// JSON quoting also escapes C# quotes, backslashes and ASCII controls.
// Escape additional C# line terminators which JSON permits verbatim.
const quote = (s: string) => JSON.stringify(s).replace(/[\u0085\u2028\u2029]/g,
  c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
const float = (n: number) => String(n) + 'f'

function setupScript(spec: AvatarGimmickSpec, stem: string) {
  const parameters = spec.items.map(i =>
    `            new VRCExpressionParameters.Parameter { name = ${quote(i.paramName)}, valueType = VRCExpressionParameters.ValueType.${i.paramType}, defaultValue = ${float(i.defaultValue)}, saved = ${i.saved}, networkSynced = ${i.synced} },`)
  const layers = spec.items.map(i =>
    `        AddLayer(fx, controls, ${quote(i.paramName)}, ${quote(i.menuLabel)}, ${quote(i.targetPath)}, AnimatorControllerParameterType.${i.paramType}, ${float(i.defaultValue)}, ${i.kind === 'outfit-swap' ? i.optionCount ?? 2 : 2});`)
  const bones = spec.physBones.map(b =>
    `        AddBone(root, ${quote(b.rootTransformName)}, ${[b.pull,b.spring,b.stiffness,b.immobility,b.gravity,b.radius,b.limitAngle].map(float).join(', ')});`)
  return `#if UNITY_EDITOR
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using VRC.SDK3.Avatars.ScriptableObjects;
using VRC.SDK3.Dynamics.PhysBone.Components;
using Control = VRC.SDK3.Avatars.ScriptableObjects.VRCExpressionsMenu.Control;

public static class ${stem}_SetupEditor
{
    [MenuItem("Tools/VR Forge/${stem}/Setup")]
    public static void Setup()
    {
        var root = Selection.activeTransform;
        if (!root || EditorUtility.IsPersistent(root)) { Debug.LogError("Select an avatar in the scene."); return; }
        var folder = AssetDatabase.GUIDToAssetPath(AssetDatabase.CreateFolder("Assets", "${stem}"));
        if (string.IsNullOrEmpty(folder)) return;
        var parameters = ScriptableObject.CreateInstance<VRCExpressionParameters>();
        parameters.parameters = new VRCExpressionParameters.Parameter[] {
${parameters.join('\n')}
        };
        AssetDatabase.CreateAsset(parameters, folder + "/Parameters.asset");
        var fx = AnimatorController.CreateAnimatorControllerAtPath(folder + "/FX.controller");
        var controls = new List<Control>();
${layers.join('\n')}
        var menu = NewMenu(folder, 1);
        int page = 1;
        for (int i = 0; i < controls.Count; i++) {
            if (menu.controls.Count == 7 && i + 1 < controls.Count) {
                var next = NewMenu(folder, ++page);
                menu.controls.Add(new Control { name = "次へ", type = Control.ControlType.SubMenu, subMenu = next });
                EditorUtility.SetDirty(menu);
                menu = next;
            }
            menu.controls.Add(controls[i]);
        }
        EditorUtility.SetDirty(menu);
        EditorUtility.SetDirty(fx);
        AssetDatabase.SaveAssets();
${bones.join('\n')}
        Debug.Log("VR Forge: " + folder);
    }

    static VRCExpressionsMenu NewMenu(string folder, int page)
    {
        var menu = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
        menu.controls = new List<Control>();
        AssetDatabase.CreateAsset(menu, folder + "/Menu" + page + ".asset");
        return menu;
    }

    static void AddLayer(AnimatorController fx, List<Control> controls, string key, string label,
                         string path, AnimatorControllerParameterType type, float initial, int count)
    {
        fx.AddParameter(new AnimatorControllerParameter {
            name = key, type = type, defaultBool = initial != 0, defaultInt = (int)initial, defaultFloat = initial
        });
        fx.AddLayer("FX " + key);
        var layers = fx.layers;
        var layer = layers[layers.Length - 1];
        layer.defaultWeight = 1;
        fx.layers = layers;
        var sm = layer.stateMachine;
        var parameter = new Control.Parameter { name = key };
        if (type == AnimatorControllerParameterType.Float) {
            controls.Add(new Control { name = label, type = Control.ControlType.RadialPuppet,
                subParameters = new[] { parameter } });
            var state = sm.AddState("Emission");
            var clip = new AnimationClip { name = key };
            foreach (var channel in new[] { "r", "g", "b" })
                clip.SetCurve(path, typeof(SkinnedMeshRenderer), "material._EmissionColor." + channel, AnimationCurve.Linear(0, 0, 1, 1));
            AssetDatabase.AddObjectToAsset(clip, fx);
            state.motion = clip;
            state.timeParameter = key;
            state.timeParameterActive = true;
            state.writeDefaultValues = false;
            return;
        }
        bool outfit = type == AnimatorControllerParameterType.Int;
        for (int i = 0; i < count; i++) {
            if (i > 0) controls.Add(new Control { name = outfit ? label + " " + i : label,
                type = Control.ControlType.Toggle, parameter = parameter, value = i });
            var state = sm.AddState("Option " + i);
            if (i == (int)initial) sm.defaultState = state;
            var clip = new AnimationClip { name = key + "_" + i };
            for (int j = outfit ? 0 : 1; j < count; j++)
                clip.SetCurve(outfit ? path + "/" + j : path, typeof(GameObject), "m_IsActive",
                    AnimationCurve.Constant(0, 1, i == j ? 1 : 0));
            AssetDatabase.AddObjectToAsset(clip, fx);
            state.motion = clip;
            state.writeDefaultValues = false;
            var transition = sm.AddAnyStateTransition(state);
            transition.hasExitTime = false;
            transition.duration = 0;
            transition.canTransitionToSelf = false;
            transition.AddCondition(outfit ? AnimatorConditionMode.Equals :
                (i == 1 ? AnimatorConditionMode.If : AnimatorConditionMode.IfNot), i, key);
        }
    }

    static void AddBone(Transform root, string target, float pull, float spring, float stiffness,
                        float immobility, float gravity, float radius, float angle)
    {
        var matches = root.GetComponentsInChildren<Transform>(true).Where(t => t.name == target).ToArray();
        if (matches.Length != 1 || matches[0].GetComponent<VRCPhysBone>()) {
            Debug.LogWarning("Skipped PhysBone: " + target);
            return;
        }
        var bone = Undo.AddComponent<VRCPhysBone>(matches[0].gameObject);
        Undo.RecordObject(bone, "Configure PhysBone");
        bone.rootTransform = matches[0];
        bone.pull = pull;
        bone.spring = spring;
        bone.stiffness = stiffness;
        bone.immobility = immobility;
        bone.gravity = gravity;
        bone.radius = radius;
        bone.limitType = VRCPhysBone.LimitType.Angle;
        bone.maxAngleX = angle;
        PrefabUtility.RecordPrefabInstancePropertyModifications(bone);
    }
}
#endif
`
}

export function generateAvatarGimmickBundle(spec: AvatarGimmickSpec): GeneratedFile[] {
  const report = evaluateAvatarGimmick(spec)
  if (report.errors.length || report.status === 'over')
    throw new RangeError(report.errors.join('\n') || '同期パラメータが 256 bit を超えています')
  const stem = safeName(spec.avatarName).slice(0, 47).replace(/_$/, '')
  const parameters = spec.items.map(({ paramName, paramType, defaultValue, saved, synced }) =>
    ({ name: paramName, valueType: paramType, defaultValue, saved, networkSynced: synced }))
  const manifest = { avatarName: spec.avatarName, useModularAvatar: spec.useModularAvatar, parameters,
    menu: spec.items, physBones: spec.physBones }
  const readme = `# VRChat アバター設定

1. VCC で Avatars SDK を導入し、シーンをバックアップします。JSON の targetPath はアバター直下からの相対パスです。衣装の子は 0, 1, 2 … と命名し、選択解除時は 0 に戻ります。発光は SkinnedMeshRenderer の _EmissionColor (RGB) を 0〜1 で制御します。シェーダーに合わせてクリップを調整してください。
2. ${stem}_SetupEditor.cs を Assets/Editor に置きます。シーンでアバターのルートを選択し、Tools → VR Forge → ${stem} → Setup を実行します。
3. 新規フォルダーの出力と Console を確認します。PhysBone は名前が一意で未設定の Transform に直接追加されます。角度・半径・干渉を確認し、シーンを保存します。

## ${spec.useModularAvatar ? 'Modular Avatar で統合' : 'SDK3 で設定'}

${spec.useModularAvatar
    ? 'アバター直下の子に MA Merge Animator を追加し、FX.controller を FX、パスを Absolute に設定します。MA Menu Installer に Menu1.asset を指定します。MA Parameters に JSON と同じ名前・型・初期値・保存・同期設定を登録し、名前の自動変更を無効にします。'
    : 'Avatar Descriptor の Expressions に Parameters.asset と Menu1.asset、Playable Layers の FX に FX.controller を割り当てます。既存設定がある場合は内容を統合してから割り当てます。Modular Avatar を使う場合は MA Merge Animator と MA Menu Installer で統合し、MA Parameters に JSON の設定を登録します。'}

## Performance Rank

同期コストはこのセット単体で ${report.syncedBits} / 256 bit です。既存分も合算し、SDK の Builder で Performance Rank とメニュー動作を確認します。

${report.notes.map(note => '- ' + note).join('\n')}
`
  return [
    { filename: stem + '_parameters.json', language: 'json', content: JSON.stringify(manifest, null, 2) },
    { filename: stem + '_SetupEditor.cs', language: 'csharp', content: setupScript(spec, stem) },
    { filename: 'README_VRChat_Avatar.md', language: 'markdown', content: readme },
  ]
}
