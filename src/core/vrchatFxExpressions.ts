import { quoteCSharp as quote } from './csharp'
import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'
import type { OscGimmickControl, OscGimmickPad } from './vrchatOscPad'

export const VRCHAT_HAND_GESTURES = [
  'Neutral', 'Fist', 'HandOpen', 'Fingerpoint', 'Victory', 'RockNRoll', 'HandGun', 'ThumbsUp',
] as const

export const FX_EXPRESSION_TEST_PARAM = 'VRForge_FxTest'
const reservedLockParams = new Set([
  FX_EXPRESSION_TEST_PARAM,
  'IsLocal', 'PreviewMode', 'Viseme', 'Voice', 'GestureLeft', 'GestureRight',
  'GestureLeftWeight', 'GestureRightWeight', 'AngularY', 'VelocityX', 'VelocityY',
  'VelocityZ', 'VelocityMagnitude', 'Upright', 'Grounded', 'Seated', 'AFK',
  'TrackingType', 'VRMode', 'MuteSelf', 'InStation', 'Earmuffs', 'IsOnFriendsList',
  'AvatarVersion', 'IsAnimatorEnabled', 'UserEyeTracking', 'UserFaceTracking',
  'ScaleModified', 'ScaleFactor', 'ScaleFactorInverse', 'EyeHeightAsMeters', 'EyeHeightAsPercent',
])

export type HandSide = 'Left' | 'Right'
export type GestureId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7

export interface BlendShapeKey {
  name: string
  weight: number
}

export interface FxExpressionSlot {
  id: string
  label: string
  hand: HandSide
  gesture: GestureId
  blendShapes: BlendShapeKey[]
  lockBlink: boolean
  lockMouth: boolean
  blinkExclusionShapes: string[]
}

export interface FxExpressionDesignSpec {
  avatarName: string
  faceMeshPath: string
  writeDefaults: boolean
  useModularAvatar: boolean
  addExpressionLockToggle: boolean
  lockParamName: string
  slots: FxExpressionSlot[]
}

export interface FxExpressionEvaluationReport {
  slotCount: number
  blendShapeCount: number
  resetBlendShapes: string[]
  resetShapes: string[]
  syncedBits: number
  limitBits: number
  remainingBits: number
  status: 'ok' | 'warn' | 'over'
  errors: string[]
  warnings: string[]
  notes: string[]
  writeDefaults: boolean
  useModularAvatar: boolean
  addExpressionLockToggle: boolean
}

function shape(name: string, weight: number): BlendShapeKey {
  return { name, weight }
}

function expressionSet(hand: HandSide, prefix: string): FxExpressionSlot[] {
  const id = (key: string) => prefix + key
  const label = (text: string) => (prefix ? `${hand === 'Left' ? '左' : '右'}・${text}` : text)
  return [
    {
      id: id('smile'), label: label('笑顔'), hand, gesture: 1,
      blendShapes: [shape('Fcl_ALL_Smile', 100), shape('Fcl_EYE_Smile', 80), shape('Fcl_MTH_Smile', 60)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: id('jito'), label: label('ジト目'), hand, gesture: 2,
      blendShapes: [shape('Fcl_EYE_Jito', 100), shape('Fcl_BROW_Jito', 60)],
      lockBlink: true, lockMouth: false, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: id('surprised'), label: label('驚き'), hand, gesture: 3,
      blendShapes: [shape('Fcl_EYE_Surprised', 100), shape('Fcl_BROW_Surprised', 70), shape('Fcl_MTH_Surprised', 80)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: id('wink'), label: label('ウインク'), hand, gesture: 4,
      blendShapes: [shape('Fcl_EYE_Wink', 100), shape('Fcl_MTH_Smile', 50)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: id('doya'), label: label('ドヤ顔'), hand, gesture: 5,
      blendShapes: [shape('Fcl_EYE_Doya', 90), shape('Fcl_BROW_Doya', 80), shape('Fcl_MTH_Doya', 40)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: id('tere'), label: label('照れ'), hand, gesture: 6,
      blendShapes: [shape('Fcl_CHEEK_Tere', 90), shape('Fcl_EYE_Tere', 60), shape('Fcl_MTH_Tere', 50)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: id('kira'), label: label('キラキラ'), hand, gesture: 7,
      blendShapes: [shape('Fcl_EYE_Kira', 100), shape('Fcl_MTH_Kira', 70)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
  ]
}

function questSlots(): FxExpressionSlot[] {
  return [
    {
      id: 'smile', label: '笑顔', hand: 'Right', gesture: 1,
      blendShapes: [shape('Fcl_ALL_Smile', 100), shape('Fcl_EYE_Smile', 80)],
      lockBlink: true, lockMouth: false, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: 'surprised', label: '驚き', hand: 'Right', gesture: 2,
      blendShapes: [shape('Fcl_EYE_Surprised', 100), shape('Fcl_MTH_Surprised', 80)],
      lockBlink: true, lockMouth: true, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: 'wink', label: 'ウインク', hand: 'Right', gesture: 3,
      blendShapes: [shape('Fcl_EYE_Wink', 100)],
      lockBlink: true, lockMouth: false, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
    {
      id: 'tere', label: '照れ', hand: 'Right', gesture: 4,
      blendShapes: [shape('Fcl_CHEEK_Tere', 90), shape('Fcl_EYE_Tere', 60)],
      lockBlink: true, lockMouth: false, blinkExclusionShapes: ['Fcl_EYE_Blink'],
    },
  ]
}

export const FX_EXPRESSION_PRESETS: FxExpressionDesignSpec[] = [
  {
    avatarName: '基本 7 表情（右手ジェスチャー）',
    faceMeshPath: 'Body',
    writeDefaults: false,
    useModularAvatar: true,
    addExpressionLockToggle: true,
    lockParamName: 'ExpressionLock',
    slots: expressionSet('Right', ''),
  },
  {
    avatarName: '左右 14 表情（両手フル）',
    faceMeshPath: 'Body',
    writeDefaults: false,
    useModularAvatar: true,
    addExpressionLockToggle: true,
    lockParamName: 'ExpressionLock',
    slots: [...expressionSet('Left', 'left_'), ...expressionSet('Right', 'right_')],
  },
  {
    avatarName: '軽量 4 表情（Quest 向け最小）',
    faceMeshPath: 'Body',
    writeDefaults: false,
    useModularAvatar: false,
    addExpressionLockToggle: false,
    lockParamName: '',
    slots: questSlots(),
  },
]

const eyeShapePattern = /(?:blink|eye|wink|smile|happy|joy|fun|relax|まばたき|瞬き|ウィンク|目|笑)/i
const mouthShapePattern = /(?:mouth|mth|jaw|vrc[._]?v[._]?|viseme|lip|くち|口|唇)/i
const forbiddenParamPattern = /[\s\p{Cc}\p{Cf}\p{Cs}#*?\[\]{},/]/u

function lockedNameValid(name: string) {
  return name.length > 0 && !forbiddenParamPattern.test(name)
}

interface Analyzed {
  spec: FxExpressionDesignSpec
  report: FxExpressionEvaluationReport
}

function analyze(spec: FxExpressionDesignSpec): Analyzed {
  const errors: string[] = []
  const warnings: string[] = []
  const raw = (spec && typeof spec === 'object' ? spec : {}) as Partial<FxExpressionDesignSpec>
  const avatarName = typeof raw.avatarName === 'string' ? raw.avatarName.trim() : ''
  const faceMeshPath = typeof raw.faceMeshPath === 'string' ? raw.faceMeshPath.trim() : ''
  const writeDefaults = raw.writeDefaults === true
  const useModularAvatar = raw.useModularAvatar === true
  const addExpressionLockToggle = raw.addExpressionLockToggle === true
  const lockParamName = typeof raw.lockParamName === 'string' ? raw.lockParamName.trim() : ''

  if (!avatarName) errors.push('アバター名 (avatarName) を入力してください。')
  if (!faceMeshPath) errors.push('Face メッシュパス (faceMeshPath) を入力してください。')
  if (addExpressionLockToggle) {
    if (!lockParamName) errors.push('表情固定のパラメータ名 (lockParamName) を入力してください。')
    else if (!lockedNameValid(lockParamName))
      errors.push('lockParamName に OSC・Animator で禁止されている文字は使えません。')
    else if (reservedLockParams.has(lockParamName))
      errors.push(`lockParamName「${lockParamName}」は予約パラメータ名です。`)
  }

  const rawSlots = Array.isArray(raw.slots) ? raw.slots : null
  if (!rawSlots) errors.push('スロットを 1 つ以上追加してください。')
  else if (rawSlots.length === 0) errors.push('スロットを 1 つ以上追加してください。')

  const slots: FxExpressionSlot[] = []
  const combos = new Set<string>()
  if (rawSlots) {
    for (let i = 0; i < rawSlots.length; i++) {
      const field = `スロット ${i + 1}`
      const rawSlot = rawSlots[i] as Partial<FxExpressionSlot> | null | undefined
      if (!rawSlot || typeof rawSlot !== 'object') {
        errors.push(`${field} が無効です（null または未定義）。`)
        continue
      }
      const hand = rawSlot.hand === 'Left' || rawSlot.hand === 'Right' ? rawSlot.hand : null
      if (!hand) errors.push(`${field} の hand は Left または Right で指定してください。`)
      const rawGesture = rawSlot.gesture
      const gestureValid = typeof rawGesture === 'number' && Number.isInteger(rawGesture)
        && rawGesture >= 0 && rawGesture <= 7
      if (!gestureValid) errors.push(`${field} の gesture は 0〜7 の整数で指定してください。`)
      const gesture: GestureId = gestureValid ? rawGesture as GestureId : 0
      if (hand && gestureValid) {
        const combo = `${hand}:${gesture}`
        if (combos.has(combo))
          errors.push(`${field} の hand と gesture が重複しています: ${hand} / ${gesture}`)
        combos.add(combo)
      }

      const rawShapes = rawSlot.blendShapes
      const blendShapes: BlendShapeKey[] = []
      if (!Array.isArray(rawShapes)) {
        errors.push(`${field} の blendShapes は配列で指定してください。`)
      } else {
        const seen = new Set<string>()
        for (let j = 0; j < rawShapes.length; j++) {
          const rawShape = rawShapes[j] as Partial<BlendShapeKey> | null | undefined
          const shapeField = `${field} の BlendShape ${j + 1}`
          if (!rawShape || typeof rawShape !== 'object') {
            errors.push(`${shapeField} が無効です（null または未定義）。`)
            continue
          }
          const name = typeof rawShape.name === 'string' ? rawShape.name.trim() : ''
          if (!name) errors.push(`${shapeField} の name を入力してください。`)
          const weight = rawShape.weight
          const weightValid = typeof weight === 'number' && Number.isFinite(weight)
            && weight >= 0 && weight <= 100 && Number.isFinite(Math.fround(weight))
          if (!weightValid)
            errors.push(`${shapeField}${name ? ` (${name})` : ''} の weight は 0〜100 の有限数で指定してください。`)
          if (name) {
            if (seen.has(name)) errors.push(`${field} の BlendShape 名が重複しています: ${name}`)
            seen.add(name)
          }
          if (name) blendShapes.push({ name, weight: weightValid ? weight as number : 0 })
        }
      }

      const exclusionRaw = rawSlot.blinkExclusionShapes
      const blinkExclusionShapes = Array.isArray(exclusionRaw)
        ? exclusionRaw.filter((item): item is string => typeof item === 'string')
          .map(item => item.trim()).filter(Boolean)
        : []
      const label = typeof rawSlot.label === 'string' ? rawSlot.label.trim() : ''
      const id = typeof rawSlot.id === 'string' && rawSlot.id.trim() ? rawSlot.id.trim() : `slot-${i + 1}`
      const lockBlink = rawSlot.lockBlink === true
      const lockMouth = rawSlot.lockMouth === true
      slots.push({
        id, label, hand: hand ?? 'Right', gesture, blendShapes,
        lockBlink, lockMouth, blinkExclusionShapes,
      })
      if (blendShapes.length) {
        const slotName = `${field}${label ? ` (${label})` : ''}`
        if (!lockBlink) {
          const hit = blendShapes.find(item => eyeShapePattern.test(item.name))
          if (hit)
            warnings.push(`${slotName} は目系 BlendShape「${hit.name}」を使っていますが lockBlink が OFF です。まばたきが貫通する可能性があります。`)
        }
        if (!lockMouth) {
          const hit = blendShapes.find(item => mouthShapePattern.test(item.name))
          if (hit)
            warnings.push(`${slotName} は口系 BlendShape「${hit.name}」を使っていますが lockMouth が OFF です。リップシンクと干渉する可能性があります。`)
        }
      }
    }
  }

  if (writeDefaults)
    warnings.push('Write Defaults が ON です。既存の FX レイヤーと混在すると BlendShape が残るため、VRChat では Write Defaults OFF を推奨します。')

  const resetBlendShapes = [...new Set(slots.flatMap(slot => slot.blendShapes.map(item => item.name)))]
  const syncedBits = addExpressionLockToggle ? 1 : 0
  const limitBits = 256
  const over = syncedBits > limitBits
  const status: FxExpressionEvaluationReport['status'] = over ? 'over'
    : errors.length || warnings.length ? 'warn' : 'ok'
  const notes = [
    'GestureLeft / GestureRight は VRChat 組み込みパラメータのため同期ビットを消費しません。',
    'Write Defaults OFF では Neutral クリップで全使用 BlendShape を 0f にリセットします。',
  ]
  if (addExpressionLockToggle)
    notes.push('表情固定トグルは Bool 1 bit を消費します。')
  if (useModularAvatar)
    notes.push('Modular Avatar が未導入でも ModularAvatarMergeAnimator はリフレクションで安全にスキップします。')

  const normalized: FxExpressionDesignSpec = {
    avatarName, faceMeshPath, writeDefaults, useModularAvatar,
    addExpressionLockToggle, lockParamName, slots,
  }
  const report: FxExpressionEvaluationReport = {
    slotCount: slots.length,
    blendShapeCount: resetBlendShapes.length,
    resetBlendShapes,
    resetShapes: resetBlendShapes,
    syncedBits,
    limitBits,
    remainingBits: limitBits - syncedBits,
    status,
    errors,
    warnings,
    notes,
    writeDefaults,
    useModularAvatar,
    addExpressionLockToggle,
  }
  return { spec: normalized, report }
}

export function evaluateFxExpressionDesign(spec: FxExpressionDesignSpec): FxExpressionEvaluationReport {
  return analyze(spec).report
}

function floatLiteral(value: number) {
  const f = Math.fround(value)
  if (!Number.isFinite(f)) throw new RangeError('C# float の範囲外です。')
  return (Object.is(f, -0) ? '0' : String(f)) + 'f'
}

function boolLiteral(value: boolean) {
  return value ? 'true' : 'false'
}

function floatArray(values: string[]) {
  return values.length ? `new float[] { ${values.join(', ')} }` : 'new float[0]'
}

function stringArray(values: string[]) {
  return values.length ? `new string[] { ${values.map(quote).join(', ')} }` : 'new string[0]'
}

function modularAvatarHelpers(stem: string) {
  const manual = 'README に従って FX コントローラーと Expression Parameters を設定してください。'
  return `
    static System.Type FindMA(string name)
    {
        foreach (var assembly in System.AppDomain.CurrentDomain.GetAssemblies()) {
            var type = assembly.GetType(name);
            if (type != null) return type;
        }
        return null;
    }

    static void SetMember(object target, string name, object value)
    {
        var type = target.GetType();
        var field = type.GetField(name);
        if (field != null) {
            field.SetValue(target, field.FieldType.IsEnum ? System.Enum.Parse(field.FieldType, value.ToString()) : value);
            return;
        }
        var property = type.GetProperty(name);
        if (property == null || !property.CanWrite) throw new System.MissingMemberException(type.FullName, name);
        property.SetValue(target, property.PropertyType.IsEnum ? System.Enum.Parse(property.PropertyType, value.ToString()) : value);
    }

    static void InstallModularAvatar(Transform root, RuntimeAnimatorController controller, VRCExpressionParameters parameters)
    {
        var child = new GameObject(${quote(stem + '_MA_FX')});
        Undo.RegisterCreatedObjectUndo(child, "Install Modular Avatar FX");
        child.transform.SetParent(root, false);
        var config = FindMA("nadena.dev.modular_avatar.core.ModularAvatarMergeAnimator");
        var paramConfig = FindMA("nadena.dev.modular_avatar.core.ModularAvatarParameters");
        const string manual = ${quote(manual)};
        if (config == null || paramConfig == null) {
            Debug.LogWarning("Modular Avatar が見つかりません。" + manual, child);
            return;
        }
        try {
            var component = Undo.AddComponent(child, config);
            SetMember(component, "pathMode", "Absolute");
            SetMember(component, "animator", controller);
            SetMember(component, "layerType", "FX");
            SetMember(component, "matchAvatarWriteDefaults", true);
            SetMember(component, "deleteAttachedAnimator", false);
            var paramComponent = Undo.AddComponent(child, paramConfig);
            var field = paramConfig.GetField("parameters");
            var items = (System.Collections.IList)field.GetValue(paramComponent);
            var itemType = field.FieldType.GetGenericArguments()[0];
            foreach (var parameter in parameters.parameters) {
                var item = System.Activator.CreateInstance(itemType);
                SetMember(item, "nameOrPrefix", parameter.name);
                SetMember(item, "syncType", parameter.valueType.ToString());
                SetMember(item, "localOnly", !parameter.networkSynced);
                SetMember(item, "saved", parameter.saved);
                SetMember(item, "defaultValue", parameter.defaultValue);
                SetMember(item, "hasExplicitDefaultValue", true);
                items.Add(item);
            }
            foreach (var part in child.GetComponents<Component>()) EditorUtility.SetDirty(part);
        } catch (System.Exception e) {
            Debug.LogWarning(e.Message + " " + manual, child);
        }
    }
`
}

function setupScript(spec: FxExpressionDesignSpec, stem: string, report: FxExpressionEvaluationReport) {
  const className = `VRForge_${stem}_FxExpressionsSetup`
  const allShapes = report.resetBlendShapes
  const values = (slot?: FxExpressionSlot) => allShapes.map(name => {
    const weight = slot?.blendShapes.find(item => item.name === name)?.weight
    return weight === undefined ? '0f' : floatLiteral(weight)
  })

  const lockArg = spec.addExpressionLockToggle ? quote(spec.lockParamName) : 'null'
  const condition = (parameter: string, value: number, mode: 'Equals' | 'NotEqual' = 'Equals') =>
    `            transition.AddCondition(AnimatorConditionMode.${mode}, ${value}, ${quote(parameter)});`
  const transition = (target: string, ...conditions: string[]) => `        {
            var transition = AddTransition(machine, ${target}, ${lockArg});
${conditions.join('\n')}
        }`
  const followGestures = condition(FX_EXPRESSION_TEST_PARAM, 0)
  const neutralRight = condition('GestureRight', 0)
  const neutralLeft = condition('GestureLeft', 0)
  const unassigned = (hand: HandSide) => [0, ...spec.slots
    .filter(slot => slot.hand === hand && slot.gesture !== 0).map(slot => slot.gesture)]
    .map(gesture => condition('Gesture' + hand, gesture, 'NotEqual'))
  const slotBlocks = spec.slots.map((slot, i) => {
    const index = i + 1
    const target = `slot${index}`
    const clipName = `${slot.hand}_${slot.gesture}_${slot.label || slot.id}`
    const gestureConditions = slot.hand === 'Right'
      ? [condition('GestureRight', slot.gesture)]
      : [neutralRight, condition('GestureLeft', slot.gesture)]
    return `        var ${target}Clip = CreateClip(controller, ${quote(clipName)}, facePathInAvatar, shapes, ${floatArray(values(slot))});
        var ${target} = AddState(machine, ${target}Clip, ${index + 1}, writeDefaults, ${boolLiteral(slot.lockBlink)}, ${boolLiteral(slot.lockMouth)});
${transition(target, condition(FX_EXPRESSION_TEST_PARAM, index))}${slot.gesture === 0 ? '' : '\n'
  + transition(target, followGestures, ...gestureConditions)}`
  }).join('\n')

  const lockParamDeclaration = spec.addExpressionLockToggle
    ? `        controller.AddParameter(${quote(spec.lockParamName)}, AnimatorControllerParameterType.Bool);`
    : ''
  const expressionParam = (name: string, type: 'Int' | 'Bool', synced: boolean) =>
    `            new VRCExpressionParameters.Parameter { name = ${quote(name)}, valueType = VRCExpressionParameters.ValueType.${type}, defaultValue = 0f, saved = false, networkSynced = ${boolLiteral(synced)} },`

  return `#if UNITY_EDITOR
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using VRC.SDK3.Avatars.Components;
using VRC.SDK3.Avatars.ScriptableObjects;

public static class ${className}
{
    [MenuItem(${quote(`VRForge/Expressions/${stem}`)})]
    public static void Setup()
    {
        var root = Selection.activeTransform;
        if (!root || EditorUtility.IsPersistent(root)) { Debug.LogError("シーンのアバターのルートを選択してください。"); return; }
        Undo.SetCurrentGroupName("VR Forge FX Expressions Setup");
        int group = Undo.GetCurrentGroup();
        const string facePath = ${quote(spec.faceMeshPath)};
        var face = FindFace(root, facePath);
        if (!face || !face.sharedMesh) { Debug.LogError("Face の SkinnedMeshRenderer が見つかりません: " + facePath); return; }
        var facePathInAvatar = AnimationUtility.CalculateTransformPath(face.transform, root);
        string[] shapes = ${stringArray(allShapes)};
        foreach (var shape in shapes)
            if (face.sharedMesh.GetBlendShapeIndex(shape) < 0)
                Debug.LogWarning("BlendShape が見つかりません: " + shape, face);

        var controller = AnimatorController.CreateAnimatorControllerAtPath(
            AssetDatabase.GenerateUniqueAssetPath(${quote(`Assets/${stem}_FX.controller`)}));
        controller.AddParameter("GestureLeft", AnimatorControllerParameterType.Int);
        controller.AddParameter("GestureRight", AnimatorControllerParameterType.Int);
        controller.AddParameter(${quote(FX_EXPRESSION_TEST_PARAM)}, AnimatorControllerParameterType.Int);
${lockParamDeclaration}
        // Write Defaults: ${spec.writeDefaults ? 'ON' : 'OFF'}
        const bool writeDefaults = ${boolLiteral(spec.writeDefaults)};
        var layers = controller.layers;
        layers[0].name = "FX Expressions";
        layers[0].defaultWeight = 1f;
        controller.layers = layers;
        var machine = layers[0].stateMachine;

        var neutralClip = CreateClip(controller, "Neutral", facePathInAvatar, shapes, ${floatArray(values())});
        var neutral = AddState(machine, neutralClip, 0, writeDefaults, false, false);
        machine.defaultState = neutral;
${transition('neutral', followGestures, neutralRight, neutralLeft)}

        // An unmapped gesture clears the previous expression without entering the Neutral state.
        var unassigned = AddState(machine, neutralClip, 1, writeDefaults, false, false);
        unassigned.name = "Unassigned";
${transition('unassigned', followGestures, ...unassigned('Right'))}
${transition('unassigned', followGestures, neutralRight, ...unassigned('Left'))}
${slotBlocks}

        var parameters = ScriptableObject.CreateInstance<VRCExpressionParameters>();
        parameters.parameters = new VRCExpressionParameters.Parameter[] {
${expressionParam(FX_EXPRESSION_TEST_PARAM, 'Int', false)}
${spec.addExpressionLockToggle ? expressionParam(spec.lockParamName, 'Bool', true) : ''}
        };
        AssetDatabase.CreateAsset(parameters,
            AssetDatabase.GenerateUniqueAssetPath(${quote(`Assets/${stem}_FX_Parameters.asset`)}));
        EditorUtility.SetDirty(controller);
${spec.useModularAvatar ? '        InstallModularAvatar(root, controller, parameters);\n' : ''}        AssetDatabase.SaveAssets();
        Undo.CollapseUndoOperations(group);
        EditorGUIUtility.PingObject(controller);
        Debug.Log("VR Forge: FX Expressions Setup (" + shapes.Length + " BlendShapes)");
    }

    static SkinnedMeshRenderer FindFace(Transform root, string path)
    {
        if (!string.IsNullOrEmpty(path))
        {
            var direct = root.Find(path);
            if (direct)
            {
                var renderer = direct.GetComponent<SkinnedMeshRenderer>();
                if (renderer) return renderer;
            }
        }
        foreach (var renderer in root.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            if (AnimationUtility.CalculateTransformPath(renderer.transform, root) == path)
                return renderer;
        return null;
    }

    static AnimationClip CreateClip(AnimatorController controller, string name, string facePath,
        string[] shapes, float[] values)
    {
        var clip = new AnimationClip { name = name };
        AssetDatabase.AddObjectToAsset(clip, controller);
        for (int i = 0; i < shapes.Length; i++)
            clip.SetCurve(facePath, typeof(SkinnedMeshRenderer), "blendShape." + shapes[i],
                AnimationCurve.Constant(0f, 1f, values[i]));
        EditorUtility.SetDirty(clip);
        return clip;
    }

    static AnimatorState AddState(AnimatorStateMachine machine, AnimationClip clip,
        int index, bool writeDefaults, bool lockBlink, bool lockMouth)
    {
        var state = machine.AddState(clip.name, new Vector3(300, 60 * index, 0));
        state.motion = clip;
        state.writeDefaultValues = writeDefaults;
        var tracking = state.AddStateMachineBehaviour<VRCAnimatorTrackingControl>();
        tracking.trackingEyes = lockBlink ? VRCAnimatorTrackingControl.TrackingType.Animation : VRCAnimatorTrackingControl.TrackingType.Tracking;
        tracking.trackingMouth = lockMouth ? VRCAnimatorTrackingControl.TrackingType.Animation : VRCAnimatorTrackingControl.TrackingType.Tracking;
        EditorUtility.SetDirty(tracking);
        return state;
    }

    static AnimatorStateTransition AddTransition(AnimatorStateMachine machine, AnimatorState target, string lockParam)
    {
        var transition = machine.AddAnyStateTransition(target);
        transition.hasExitTime = false;
        transition.duration = 0f;
        transition.canTransitionToSelf = false;
        if (!string.IsNullOrEmpty(lockParam))
            transition.AddCondition(AnimatorConditionMode.IfNot, 0, lockParam);
        return transition;
    }
${spec.useModularAvatar ? modularAvatarHelpers(stem) : ''}}
#endif
`
}

export function generateFxExpressionBundle(spec: FxExpressionDesignSpec): GeneratedFile[] {
  const analyzed = analyze(spec)
  const { report } = analyzed
  if (report.errors.length || report.status === 'over')
    throw new RangeError(report.errors.join('\n') || 'FX 表情設計が上限を超えています。')
  const normalized = analyzed.spec
  const stem = unityPackageStem(normalized.avatarName, 'FxExpressions')
  const mode = normalized.useModularAvatar ? 'Modular Avatar' : 'SDK3 直接'
  const rows = normalized.slots.map((slot, i) =>
    `| ${i + 1} | ${slot.hand} | ${slot.gesture} ${VRCHAT_HAND_GESTURES[slot.gesture]}${slot.gesture === 0 ? '（OSC 専用）' : ''} | ${(slot.label || slot.id).replace(/[|\r\n]/g, ' ')} | `
    + `${slot.blendShapes.map(item => `${item.name} ${item.weight}%`).join(', ') || 'なし'} |`).join('\n')
  const readme = `# VRChat FX 表情・ハンドサイン設計（${stem}）

1. VCC で Avatars SDK を導入し、シーンを複製します。${normalized.useModularAvatar ? 'Modular Avatar も導入します。' : 'Modular Avatar を使わない場合は SDK3 の FX レイヤーとパラメータを直接設定します。'}
2. パッケージをインポートするか、ZIP の中身を Editor フォルダーごと Assets に配置します。直接配置の場合は Unity の再コンパイルを待ちます。
3. Hierarchy でアバターのルートを選択し、Unity メニュー VRForge → Expressions → ${stem} を実行します。Face SkinnedMeshRenderer は ${normalized.faceMeshPath} を検証し、Neutral と各表情のクリップ、単一レイヤーの FX AnimatorController、Expression Parameters アセットを生成します。
4. ${normalized.useModularAvatar ? '生成した子オブジェクトの MA Merge Animator と MA Parameters を確認します。' : 'FX コントローラーを Avatar Descriptor の Playable Layers → FX に設定し、生成した Expression Parameters を割り当てます。既存の Parameters がある場合は項目を統合してください。'} Build & Test でまばたき・リップシンク・ジェスチャーを確認します。

## 設定
- Write Defaults: ${normalized.writeDefaults ? 'ON（既存 FX との混在に注意）' : 'OFF（VRChat 推奨）'}
- 表情固定トグル: ${normalized.addExpressionLockToggle ? `${normalized.lockParamName}（Bool 1 bit）` : 'なし（0 bit）'}
- 統合方式: ${mode}
- GestureLeft / GestureRight: VRChat 組み込みパラメータ（0 bit）

## 表情スロット
| OSC 値 | 手 | Gesture | 表情 | BlendShape |
| --- | --- | --- | --- | --- |
${rows}

## Neutral リセット対象 BlendShape（${report.resetBlendShapes.length} 件）
Write Defaults OFF の Neutral クリップで全キーを 0f にリセットします。

${report.resetBlendShapes.map(name => `- ${name}`).join('\n')}

## VRCAnimatorTrackingControl
lockBlink が ON のスロットは Eyes & Eyelids を Animation に、OFF は Tracking にします。lockMouth が ON のスロットは Mouth & Jaw を Animation に、OFF は Tracking にします。これにより表情使用時のまばたき貫通やリップシンク干渉を防ぎます。

## Modular Avatar と OSC テスト
${normalized.useModularAvatar ? 'ModularAvatarMergeAnimator を Absolute で設定し、MA Parameters にカスタムパラメータを登録します。MA が使えない場合は FX コントローラーと Expression Parameters を Avatar Descriptor に手動で割り当ててください。既存の Parameters がある場合は項目を統合してください。\n\n' : ''}GestureLeft / GestureRight は VRChat 仕様で読み取り専用です。OSC テストはネットワーク非同期のローカル Int パラメータ ${FX_EXPRESSION_TEST_PARAM}（0 bit）を使います。0 でジェスチャー追従に戻り、1〜${normalized.slots.length} で表のスロットを直接表示します。通常のジェスチャー追従では右手が優先されます。${normalized.addExpressionLockToggle ? ` ${normalized.lockParamName} を ON にすると現在の表情を固定します。` : ''}
`
  const manifest = {
    ...normalized,
    slotCount: report.slotCount,
    blendShapeCount: report.blendShapeCount,
    resetBlendShapes: report.resetBlendShapes,
    syncedBits: report.syncedBits,
    limitBits: report.limitBits,
    warnings: report.warnings,
  }
  return [
    { filename: `VRForge_${stem}_FxExpressionsSetup.cs`, language: 'csharp', content: setupScript(normalized, stem, report) },
    { filename: `${stem}_FxExpressions.json`, language: 'json', content: JSON.stringify(manifest, null, 2) },
    { filename: `README_${stem}_FxExpressions.md`, language: 'markdown', content: readme },
  ]
}

export function buildFxExpressionOscPad(spec: FxExpressionDesignSpec): OscGimmickPad {
  const raw = (spec && typeof spec === 'object' ? spec : {}) as Partial<FxExpressionDesignSpec>
  const avatarName = typeof raw.avatarName === 'string' ? raw.avatarName.trim() : ''
  const slots = Array.isArray(raw.slots) ? raw.slots : []
  const controls: OscGimmickControl[] = []
  if (slots.length) {
    controls.push({
      id: 'fx-test', menuLabel: '表情テスト（0 でジェスチャー追従）', paramName: FX_EXPRESSION_TEST_PARAM,
      kind: 'outfit-swap', paramType: 'Int', optionCount: slots.length + 1, defaultValue: 0, value: 0,
      synced: false, address: '/avatar/parameters/' + FX_EXPRESSION_TEST_PARAM,
    })
  }
  const lockName = typeof raw.lockParamName === 'string' ? raw.lockParamName.trim() : ''
  if (raw.addExpressionLockToggle === true && lockedNameValid(lockName) && !reservedLockParams.has(lockName)) {
    controls.push({
      id: 'expression-lock', menuLabel: '表情固定', paramName: lockName, kind: 'toggle',
      paramType: 'Bool', optionCount: 2, defaultValue: 0, value: 0, synced: true,
      address: '/avatar/parameters/' + lockName,
    })
  }
  return { avatarName, controls }
}
