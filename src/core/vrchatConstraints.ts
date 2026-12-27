import { quoteCSharp as quote } from './csharp'
import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'
import type { OscGimmickControl, OscGimmickPad } from './vrchatOscPad'

export type VrcConstraintType = 'Parent' | 'Position' | 'Rotation' | 'Scale' | 'Aim' | 'LookAt'
export type VrcRank = 'Excellent' | 'Good' | 'Medium' | 'Poor' | 'VeryPoor'

export const VRC_CONSTRAINT_TYPES: readonly VrcConstraintType[] = [
  'Parent', 'Position', 'Rotation', 'Scale', 'Aim', 'LookAt',
]
export const VRC_CONSTRAINT_COMPONENTS: Record<VrcConstraintType, string> = {
  Parent: 'VRCParentConstraint',
  Position: 'VRCPositionConstraint',
  Rotation: 'VRCRotationConstraint',
  Scale: 'VRCScaleConstraint',
  Aim: 'VRCAimConstraint',
  LookAt: 'VRCLookAtConstraint',
}

export const CONSTRAINT_RANK_LIMITS = {
  pc: {
    count: { excellent: 100, good: 250, medium: 300, poor: 350 },
    depth: { excellent: 20, good: 50, medium: 80, poor: 100 },
  },
  quest: {
    count: { excellent: 30, good: 60, medium: 120, poor: 150 },
    depth: { excellent: 5, good: 15, medium: 35, poor: 50 },
  },
} as const
export const CONSTRAINT_SYNC_LIMIT_BITS = 256

export interface ConstraintSourceItem {
  id: string
  sourcePath: string
  weight: number
}

export interface ConstraintEntry {
  id: string
  name: string
  type: VrcConstraintType
  targetPath: string
  isActive: boolean
  globalWeight: number
  freezeToWorld: boolean
  solveInLocalSpace: boolean
  lockAxes: { x: boolean; y: boolean; z: boolean }
  sources: ConstraintSourceItem[]
  syncedToggle: boolean
  paramName: string
  defaultOn: boolean
  nestingDepth: number
}

export interface ConstraintDesignSpec {
  avatarName: string
  useModularAvatar: boolean
  constraints: ConstraintEntry[]
}

export interface ConstraintEvaluationReport {
  constraintCount: number
  maxDepth: number
  pcRank: VrcRank
  questRank: VrcRank
  syncedBits: number
  limitBits: number
  remainingBits: number
  status: 'ok' | 'warn' | 'over'
  errors: string[]
  warnings: string[]
  notes: string[]
}

const reservedParams = new Set([
  'IsLocal', 'PreviewMode', 'Viseme', 'Voice', 'GestureLeft', 'GestureRight',
  'GestureLeftWeight', 'GestureRightWeight', 'AngularY', 'VelocityX', 'VelocityY',
  'VelocityZ', 'VelocityMagnitude', 'Upright', 'Grounded', 'Seated', 'AFK',
  'TrackingType', 'VRMode', 'MuteSelf', 'InStation', 'Earmuffs', 'IsOnFriendsList',
  'AvatarVersion', 'IsAnimatorEnabled', 'UserEyeTracking', 'UserFaceTracking',
  'ScaleModified', 'ScaleFactor', 'ScaleFactorInverse', 'EyeHeightAsMeters', 'EyeHeightAsPercent',
])

const paramNamePattern = /^[A-Za-z_][A-Za-z0-9_]*$/

function source(id: string, sourcePath: string, weight = 1): ConstraintSourceItem {
  return { id, sourcePath, weight }
}

function axes(x = false, y = false, z = false) {
  return { x, y, z }
}

export const CONSTRAINT_DESIGN_PRESETS: ConstraintDesignSpec[] = [
  {
    avatarName: 'ワールド固定プロップ',
    useModularAvatar: true,
    constraints: [
      {
        id: 'worldFixedProp',
        name: 'ワールド固定プロップ',
        type: 'Parent',
        targetPath: 'Props/WorldDropProp',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: true,
        solveInLocalSpace: false,
        lockAxes: axes(),
        sources: [source('worldAnchor', 'WorldAnchor', 1)],
        syncedToggle: true,
        paramName: 'PropWorldDrop',
        defaultOn: false,
        nestingDepth: 0,
      },
    ],
  },
  {
    avatarName: '両手持ち・収納切替',
    useModularAvatar: true,
    constraints: [
      {
        id: 'twoHandProp',
        name: '両手持ち・収納切替',
        type: 'Parent',
        targetPath: 'Props/TwoHandProp',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: false,
        solveInLocalSpace: false,
        lockAxes: axes(),
        sources: [
          source('rightHand', 'RightHand', 1),
          source('leftHand', 'LeftHand', 1),
          source('chest', 'Chest', 1),
        ],
        syncedToggle: true,
        paramName: 'TwoHandHold',
        defaultOn: false,
        nestingDepth: 0,
      },
    ],
  },
  {
    avatarName: '視線追従アクセサリ',
    useModularAvatar: true,
    constraints: [
      {
        id: 'gazeLookAt',
        name: '視線追従ルックアット',
        type: 'LookAt',
        targetPath: 'Props/GazeAccessory',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: false,
        solveInLocalSpace: false,
        lockAxes: axes(false, true, false),
        sources: [source('gazeHead', 'Head', 1)],
        syncedToggle: false,
        paramName: '',
        defaultOn: false,
        nestingDepth: 0,
      },
      {
        id: 'gazeAim',
        name: '視線追従エイム',
        type: 'Aim',
        targetPath: 'Props/AimAccessory',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: false,
        solveInLocalSpace: false,
        lockAxes: axes(true, true, false),
        sources: [source('aimHead', 'Head', 1)],
        syncedToggle: false,
        paramName: '',
        defaultOn: false,
        nestingDepth: 0,
      },
    ],
  },
  {
    avatarName: 'Quest 軽量追従',
    useModularAvatar: false,
    constraints: [
      {
        id: 'questFollowA',
        name: 'Quest 軽量追従 A',
        type: 'Parent',
        targetPath: 'Props/QuestAccessoryA',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: false,
        solveInLocalSpace: false,
        lockAxes: axes(),
        sources: [source('questSourceA', 'Head', 1)],
        syncedToggle: false,
        paramName: '',
        defaultOn: false,
        nestingDepth: 2,
      },
      {
        id: 'questFollowB',
        name: 'Quest 軽量追従 B',
        type: 'Parent',
        targetPath: 'Props/QuestAccessoryB',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: false,
        solveInLocalSpace: false,
        lockAxes: axes(),
        sources: [source('questSourceB', 'Chest', 1)],
        syncedToggle: false,
        paramName: '',
        defaultOn: false,
        nestingDepth: 2,
      },
    ],
  },
]

const rankLimitRows = [
  ['PC Constraints Count', CONSTRAINT_RANK_LIMITS.pc.count],
  ['PC Constraint Depth', CONSTRAINT_RANK_LIMITS.pc.depth],
  ['Quest (Mobile) Constraints Count', CONSTRAINT_RANK_LIMITS.quest.count],
  ['Quest Constraint Depth', CONSTRAINT_RANK_LIMITS.quest.depth],
] as const

function formatRankLimits() {
  return rankLimitRows.map(([label, { excellent, good, medium, poor }]) =>
    `${label} の上限は Excellent ${excellent} / Good ${good} / Medium ${medium} / Poor ${poor}（超過は VeryPoor）です。`)
}

const rankOrder: VrcRank[] = ['Excellent', 'Good', 'Medium', 'Poor', 'VeryPoor']

function harsher(a: VrcRank, b: VrcRank): VrcRank {
  return rankOrder[Math.max(rankOrder.indexOf(a), rankOrder.indexOf(b))]
}

function grade(value: number, limits: { excellent: number; good: number; medium: number; poor: number }): VrcRank {
  if (value <= limits.excellent) return 'Excellent'
  if (value <= limits.good) return 'Good'
  if (value <= limits.medium) return 'Medium'
  if (value <= limits.poor) return 'Poor'
  return 'VeryPoor'
}

function trimmedString(value: unknown) {
  return typeof value === 'string' ? value.trim() : ''
}

function validFloat(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isFinite(Math.fround(value))
}

interface Analyzed {
  spec: ConstraintDesignSpec
  report: ConstraintEvaluationReport
}

function analyze(input: ConstraintDesignSpec): Analyzed {
  const errors: string[] = []
  const warnings: string[] = []
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<ConstraintDesignSpec>
  const avatarName = trimmedString(raw.avatarName)
  const useModularAvatar = raw.useModularAvatar === true

  if (!avatarName) errors.push('アバター名 (avatarName) を入力してください。')

  const rawConstraints = Array.isArray(raw.constraints) ? raw.constraints : null
  if (!rawConstraints) errors.push('Constraint を 1 つ以上追加してください。')
  else if (rawConstraints.length === 0) errors.push('Constraint を 1 つ以上追加してください。')

  const constraints: ConstraintEntry[] = []
  const seenParams = new Set<string>()
  const targetHasSyncedToggle = new Map<string, boolean>()
  let maxDepth = 0

  if (rawConstraints) {
    for (let i = 0; i < rawConstraints.length; i++) {
      const field = `Constraint ${i + 1}`
      const rawEntry = rawConstraints[i] as Partial<ConstraintEntry> | null | undefined
      if (!rawEntry || typeof rawEntry !== 'object') {
        errors.push(`${field} が無効です（null または未定義）。`)
        continue
      }
      const id = trimmedString(rawEntry.id) || `constraint-${i + 1}`
      const name = trimmedString(rawEntry.name)
      if (!name) errors.push(`${field} の name を入力してください。`)
      const targetPath = trimmedString(rawEntry.targetPath)
      if (!targetPath) errors.push(`${field} の targetPath を入力してください。`)
      const type = rawEntry.type
      if (!type || !VRC_CONSTRAINT_TYPES.includes(type)) {
        errors.push(`${field} の type が無効です。`)
      }

      if (!validFloat(rawEntry.globalWeight)) {
        errors.push(`${field} の globalWeight は C# float 範囲内の有限数で指定してください。`)
      } else if (rawEntry.globalWeight === 0) {
        warnings.push(`${field}${name ? ` (${name})` : ''} の globalWeight が 0 です。Constraint は無効になります。`)
      }

      const depth = rawEntry.nestingDepth
      const depthValid = typeof depth === 'number' && Number.isFinite(depth) && depth >= 0
      if (!depthValid) {
        errors.push(`${field} の nestingDepth は 0 以上の有限数で指定してください。`)
      } else {
        maxDepth = Math.max(maxDepth, depth as number)
      }

      const rawSources = rawEntry.sources
      const sources: ConstraintSourceItem[] = []
      let weightSum = 0
      if (!Array.isArray(rawSources) || rawSources.length === 0) {
        errors.push(`${field} の sources を 1 つ以上追加してください。`)
      } else {
        for (let j = 0; j < rawSources.length; j++) {
          const rawSource = rawSources[j] as Partial<ConstraintSourceItem> | null | undefined
          const sourceField = `${field} のソース ${j + 1}`
          if (!rawSource || typeof rawSource !== 'object') {
            errors.push(`${sourceField} が無効です（null または未定義）。`)
            continue
          }
          const sourcePath = trimmedString(rawSource.sourcePath)
          if (!sourcePath && rawSource.sourcePath !== '') errors.push(`${sourceField} の sourcePath を入力してください。`)
          if (!validFloat(rawSource.weight)) {
            errors.push(`${sourceField} の weight は C# float 範囲内の有限数で指定してください。`)
          } else {
            weightSum += rawSource.weight
          }
          const sourceId = trimmedString(rawSource.id) || `${id}-source-${j + 1}`
          sources.push({ id: sourceId, sourcePath, weight: validFloat(rawSource.weight) ? rawSource.weight : 0 })
        }
        if (rawSources.length > 0 && sources.length > 0 && weightSum === 0) {
          warnings.push(`${field}${name ? ` (${name})` : ''} のソース weight 合計が 0 です。`)
        }
      }

      const syncedToggle = rawEntry.syncedToggle === true
      const paramName = trimmedString(rawEntry.paramName)
      if (targetPath && type && VRC_CONSTRAINT_TYPES.includes(type)) {
        const key = `${type}:${targetPath}`
        const previousToggle = targetHasSyncedToggle.get(key)
        const hasSyncedToggle = syncedToggle || previousToggle === true
        // Unity curve bindings identify Constraint components by path and type.
        if (previousToggle !== undefined && hasSyncedToggle)
          errors.push(`${field}: 対象「${targetPath}」の ${type} が複数あり、同期トグルで個別に制御できません。`)
        targetHasSyncedToggle.set(key, hasSyncedToggle)
      }
      if (syncedToggle) {
        if (!paramName) errors.push(`${field} の paramName を入力してください。`)
        else {
          if (!paramNamePattern.test(paramName))
            errors.push(`${field} の paramName は ASCII の識別子（英字・数字・アンダースコア）で指定してください: ${paramName}`)
          else if (reservedParams.has(paramName))
            errors.push(`${field} の paramName「${paramName}」は VRChat の予約パラメータ名です。`)
          if (seenParams.has(paramName)) errors.push(`paramName が重複しています: ${paramName}`)
          seenParams.add(paramName)
        }
      }

      const freezeToWorld = rawEntry.freezeToWorld === true
      if (freezeToWorld && (type === 'Scale' || type === 'Aim' || type === 'LookAt')) {
        warnings.push(`${field}${name ? ` (${name})` : ''} は freezeToWorld が ON ですが ${type} では非推奨です。Parent または Position を推奨します。`)
      }

      const lockAxesRaw = rawEntry.lockAxes
      const lockAxes = {
        x: lockAxesRaw?.x === true,
        y: lockAxesRaw?.y === true,
        z: lockAxesRaw?.z === true,
      }
      constraints.push({
        id,
        name,
        type: (type && VRC_CONSTRAINT_TYPES.includes(type) ? type : 'Parent') as VrcConstraintType,
        targetPath,
        isActive: rawEntry.isActive === true,
        globalWeight: validFloat(rawEntry.globalWeight) ? rawEntry.globalWeight : 0,
        freezeToWorld,
        solveInLocalSpace: rawEntry.solveInLocalSpace === true,
        lockAxes,
        sources,
        syncedToggle,
        paramName,
        defaultOn: rawEntry.defaultOn === true,
        nestingDepth: depthValid ? depth as number : 0,
      })
    }
  }

  const uniqueSyncedParams = new Set<string>()
  if (Array.isArray(raw?.constraints)) {
    for (const entry of raw.constraints as Partial<ConstraintEntry>[]) {
      if (!entry || typeof entry !== 'object' || entry.syncedToggle !== true) continue
      const paramName = trimmedString(entry.paramName)
      if (paramName && paramNamePattern.test(paramName) && !reservedParams.has(paramName)) uniqueSyncedParams.add(paramName)
    }
  }
  const syncedBits = uniqueSyncedParams.size
  if (syncedBits > CONSTRAINT_SYNC_LIMIT_BITS) {
    errors.push(`同期パラメータが ${CONSTRAINT_SYNC_LIMIT_BITS} bit を超えています (${syncedBits} / ${CONSTRAINT_SYNC_LIMIT_BITS} bit)。`)
  }

  const constraintCount = constraints.length
  const pcCountRank = grade(constraintCount, CONSTRAINT_RANK_LIMITS.pc.count)
  const pcDepthRank = grade(maxDepth, CONSTRAINT_RANK_LIMITS.pc.depth)
  const pcRank = harsher(pcCountRank, pcDepthRank)
  const questCountRank = grade(constraintCount, CONSTRAINT_RANK_LIMITS.quest.count)
  const questDepthRank = grade(maxDepth, CONSTRAINT_RANK_LIMITS.quest.depth)
  const questRank = harsher(questCountRank, questDepthRank)

  if (questRank === 'Poor' || questRank === 'VeryPoor') {
    warnings.push(`Quest 推定ランクが ${questRank} です。Constraint 数と入れ子の Depth を削減してください。`)
  }

  const status: ConstraintEvaluationReport['status'] = syncedBits > CONSTRAINT_SYNC_LIMIT_BITS ? 'over'
    : errors.length || warnings.length ? 'warn' : 'ok'

  const notes = [
    'VRC Constraints は VRChat SDK 3.7 以降の Avatars SDK で利用できます。',
    'Performance Rank は Constraint 数と最大の入れ子 Depth から推定します。',
    '同期トグルはユニークな有効 paramName ごとに Bool 1 bit として計算します。',
    ...formatRankLimits(),
  ]

  const normalized: ConstraintDesignSpec = { avatarName, useModularAvatar, constraints }
  const report: ConstraintEvaluationReport = {
    constraintCount,
    maxDepth,
    pcRank,
    questRank,
    syncedBits,
    limitBits: CONSTRAINT_SYNC_LIMIT_BITS,
    remainingBits: CONSTRAINT_SYNC_LIMIT_BITS - syncedBits,
    status,
    errors,
    warnings,
    notes,
  }
  return { spec: normalized, report }
}

export function evaluateConstraintDesign(spec: ConstraintDesignSpec): ConstraintEvaluationReport {
  return analyze(spec).report
}

function floatLiteral(value: number, label = '値') {
  const f = Math.fround(value)
  if (!Number.isFinite(f)) throw new RangeError(`${label} が C# float の範囲外です。`)
  return (Object.is(f, -0) ? '0' : String(f)) + 'f'
}

const bool = (value: boolean) => (value ? 'true' : 'false')
const stringArray = (values: string[]) => values.length ? `new string[] { ${values.map(quote).join(', ')} }` : 'new string[0]'
const floatArray = (values: number[], label: string) =>
  values.length ? `new float[] { ${values.map(value => floatLiteral(value, label)).join(', ')} }` : 'new float[0]'

const maGuide = 'MA Merge Animator に生成した FX Controller を設定し、Layer Type を FX、Path Mode を Absolute にします。MA Parameters に同期 Bool と初期値を登録してください。'
const sdkGuide = 'Avatar Descriptor の Playable Layers → FX と Expressions → Parameters に生成アセットを接続してください。既存設定がある場合は FX レイヤーと同期 Bool を統合し、名前の衝突とビット上限を確認してください。'

function uniqueSyncedToggles(spec: ConstraintDesignSpec) {
  const seen = new Set<string>()
  const toggles: { name: string; defaultOn: boolean; target: string }[] = []
  for (const [i, entry] of spec.constraints.entries()) {
    if (!entry.syncedToggle) continue
    const name = entry.paramName.trim()
    if (!name || !paramNamePattern.test(name) || reservedParams.has(name) || seen.has(name)) continue
    seen.add(name)
    toggles.push({ name, defaultOn: entry.defaultOn === true, target: `target${i + 1}` })
  }
  return toggles
}

function modularAvatarHelpers(stem: string, spec: ConstraintDesignSpec) {
  const parameters = uniqueSyncedToggles(spec).map(({ name, defaultOn }) =>
    `            if (System.Array.Exists(controller.parameters, p => p.name == ${quote(name)}))
                AddParameter(list, itemType, ${quote(name)}, "Bool", ${defaultOn ? '1f' : '0f'}, true, false);`)
    .join('\n')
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

    static void InstallModularAvatar(Transform root, AnimatorController controller)
    {
        var config = FindMA("nadena.dev.modular_avatar.core.ModularAvatarParameters");
        var merge = FindMA("nadena.dev.modular_avatar.core.ModularAvatarMergeAnimator");
        const string manual = ${quote(maGuide)};
        if (config == null || merge == null) {
            Debug.LogWarning("Modular Avatar が見つかりません。" + manual, controller);
            return;
        }
        var child = new GameObject(${quote(stem + '_MA_Constraints')});
        Undo.RegisterCreatedObjectUndo(child, "Install Constraint Parameters");
        child.transform.SetParent(root, false);
        try {
            var animator = Undo.AddComponent(child, merge);
            Set(animator, "animator", controller);
            Set(animator, "layerType", "FX");
            Set(animator, "pathMode", "Absolute");
            Set(animator, "matchAvatarWriteDefaults", true);
            Set(animator, "deleteAttachedAnimator", false);
            var component = Undo.AddComponent(child, config);
            var field = config.GetField("parameters");
            var list = (System.Collections.IList)System.Activator.CreateInstance(field.FieldType);
            var itemType = field.FieldType.GetGenericArguments()[0];
${parameters}
            field.SetValue(component, list);
            foreach (var part in child.GetComponents<Component>()) EditorUtility.SetDirty(part);
        } catch (System.Exception e) {
            Undo.DestroyObjectImmediate(child);
            Debug.LogWarning(e.Message + " " + manual, controller);
        }
    }
`
}

const axisProperties: Record<VrcConstraintType, readonly string[]> = {
  Parent: ['Position', 'Rotation'],
  Position: ['Position'],
  Rotation: ['Rotation'],
  Scale: ['Scale'],
  Aim: ['Rotation'],
  LookAt: [],
}

function fxHelpers(stem: string, useModularAvatar: boolean) {
  return `
    static AnimatorController CreateFxController(${useModularAvatar ? '' : 'RuntimeAnimatorController existing, out bool copied'})
    {
        var path = AssetDatabase.GenerateUniqueAssetPath(${quote(`Assets/${stem}_Constraints_FX.controller`)});
${useModularAvatar ? '' : `        copied = existing is AnimatorController && AssetDatabase.CopyAsset(AssetDatabase.GetAssetPath(existing), path);
        if (copied) return AssetDatabase.LoadAssetAtPath<AnimatorController>(path);
`}        return AnimatorController.CreateAnimatorControllerAtPath(path);
    }

    static void AddToggle(AnimatorController controller, Transform root, VRCConstraintBase constraint,
        string property, string parameter, bool defaultOn)
    {
        controller.AddParameter(new AnimatorControllerParameter {
            name = parameter, type = AnimatorControllerParameterType.Bool, defaultBool = defaultOn
        });
        controller.AddLayer("VR Forge " + parameter);
        var layers = controller.layers;
        var layer = layers[layers.Length - 1];
        layer.defaultWeight = 1f;
        controller.layers = layers;

        var path = AnimationUtility.CalculateTransformPath(constraint.transform, root);
        var binding = EditorCurveBinding.DiscreteCurve(path, constraint.GetType(), property);
        var machine = layer.stateMachine;
        var off = machine.AddState("OFF");
        off.motion = CreateToggleClip(controller, parameter + "_OFF", binding, 0f);
        off.writeDefaultValues = false;
        var on = machine.AddState("ON");
        on.motion = CreateToggleClip(controller, parameter + "_ON", binding, 1f);
        on.writeDefaultValues = false;
        machine.defaultState = defaultOn ? on : off;
        AddToggleTransition(off, on, AnimatorConditionMode.If, parameter);
        AddToggleTransition(on, off, AnimatorConditionMode.IfNot, parameter);
    }

    static AnimationClip CreateToggleClip(AnimatorController controller, string name, EditorCurveBinding binding, float value)
    {
        var clip = new AnimationClip { name = name };
        AnimationUtility.SetEditorCurve(clip, binding, AnimationCurve.Constant(0f, 1f / 60f, value));
        AssetDatabase.AddObjectToAsset(clip, controller);
        return clip;
    }

    static void AddToggleTransition(AnimatorState from, AnimatorState to, AnimatorConditionMode condition, string parameter)
    {
        var transition = from.AddTransition(to);
        transition.hasExitTime = false;
        transition.duration = 0f;
        transition.AddCondition(condition, 0f, parameter);
    }
${useModularAvatar ? '' : sdkFxHelpers(stem)}`
}

function sdkFxHelpers(stem: string) {
  return `
    static int FindFxLayer(VRCAvatarDescriptor avatar)
    {
        if (!avatar || avatar.baseAnimationLayers == null) return -1;
        return System.Array.FindIndex(avatar.baseAnimationLayers, layer => layer.type == VRCAvatarDescriptor.AnimLayerType.FX);
    }

    static void InstallSdkFx(VRCAvatarDescriptor avatar, int fxIndex, bool canConnectFx,
        AnimatorController controller, VRCExpressionParameters.Parameter[] toggles)
    {
        var current = avatar && avatar.customExpressions && avatar.expressionParameters
            ? avatar.expressionParameters.parameters : null;
        var parameters = new System.Collections.Generic.List<VRCExpressionParameters.Parameter>(
            current == null ? Enumerable.Empty<VRCExpressionParameters.Parameter>() : current.Where(parameter => parameter != null));
        bool conflict = toggles.Any(toggle => parameters.Exists(parameter => parameter.name == toggle.name));
        if (conflict) parameters.Clear();
        parameters.AddRange(toggles);
        var asset = ScriptableObject.CreateInstance<VRCExpressionParameters>();
        asset.parameters = parameters.ToArray();
        bool overBudget = asset.CalcTotalCost() > VRCExpressionParameters.MAX_PARAMETER_COST
            || parameters.Count > VRCExpressionParameters.MAX_PARAMETER_COUNT;
        if (overBudget) asset.parameters = toggles;

        AssetDatabase.CreateAsset(asset, AssetDatabase.GenerateUniqueAssetPath(${quote(`Assets/${stem}_Constraints_Parameters.asset`)}));
        if (fxIndex < 0 || conflict || overBudget || !canConnectFx) {
            Debug.LogWarning(${quote(sdkGuide)}, controller);
            return;
        }
        Undo.RecordObject(avatar, "Connect Constraint FX");
        avatar.customizeAnimationLayers = true;
        avatar.baseAnimationLayers[fxIndex].isDefault = false;
        avatar.baseAnimationLayers[fxIndex].isEnabled = true;
        avatar.baseAnimationLayers[fxIndex].animatorController = controller;
        avatar.customExpressions = true;
        avatar.expressionParameters = asset;
        if (!avatar.expressionsMenu) {
            var menu = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
            AssetDatabase.CreateAsset(menu, AssetDatabase.GenerateUniqueAssetPath(${quote(`Assets/${stem}_Constraints_Menu.asset`)}));
            avatar.expressionsMenu = menu;
        }
        PrefabUtility.RecordPrefabInstancePropertyModifications(avatar);
        EditorUtility.SetDirty(avatar);
    }
`
}

function setupScript(spec: ConstraintDesignSpec, stem: string, report: ConstraintEvaluationReport) {
  const className = `VRForge_${stem}_ConstraintSetup`
  const hasToggles = spec.constraints.some(entry => entry.syncedToggle)
  const hasLookAt = spec.constraints.some(entry => entry.type === 'LookAt')
  const targets: string[] = []
  const lines: string[] = []
  for (const [i, entry] of spec.constraints.entries()) {
    const index = i + 1
    const component = VRC_CONSTRAINT_COMPONENTS[entry.type]
    const sourcePaths = entry.sources.map(item => item.sourcePath)
    const weights = entry.sources.map(item => item.weight)
    const lockAxes = entry.lockAxes
    const isActive = entry.syncedToggle && !entry.freezeToWorld ? entry.defaultOn : entry.isActive
    const freezeToWorld = entry.freezeToWorld && (!entry.syncedToggle || entry.defaultOn)
    lines.push(`        // ${quote(`Constraint ${index}: ${entry.name} (${entry.type})`)}`)
    targets.push(`        var target${index} = FindTarget(root, ${quote(entry.targetPath)});`)
    lines.push(`        if (target${index} != null)`, '        {')
    lines.push(`            var constraint${index} = Undo.AddComponent<${component}>(target${index}.gameObject);`)
    for (const property of axisProperties[entry.type]) {
      for (const axis of ['x', 'y', 'z'] as const) {
        lines.push(`            constraint${index}.Affects${property}${axis.toUpperCase()} = ${bool(!lockAxes[axis])};`)
      }
    }
    if (entry.type === 'LookAt') {
      lines.push(`            ConfigureLookAtAxes(constraint${index}, ${bool(!lockAxes.x)}, ${bool(!lockAxes.y)}, ${bool(!lockAxes.z)});`)
    }
    lines.push(`            Configure(root, constraint${index}, ${bool(isActive)}, ${floatLiteral(entry.globalWeight, `Constraint ${index} の globalWeight`)}, ${bool(freezeToWorld)}, ${bool(entry.solveInLocalSpace)}, ${stringArray(sourcePaths)}, ${floatArray(weights, `Constraint ${index} の weight`)});`)
    if (entry.syncedToggle) {
      const property = entry.freezeToWorld ? 'FreezeToWorld' : 'IsActive'
      lines.push(`            AddToggle(controller, root, constraint${index}, nameof(VRCConstraintBase.${property}), ${quote(entry.paramName)}, ${bool(entry.defaultOn)});`)
    }
    lines.push('        }')
  }

  const synced = uniqueSyncedToggles(spec)
  const toggles = synced.map(({ name, defaultOn, target }) =>
    `            ${target} == null ? null : new VRCExpressionParameters.Parameter { name = ${quote(name)}, valueType = VRCExpressionParameters.ValueType.Bool, defaultValue = ${defaultOn ? '1f' : '0f'}, saved = true, networkSynced = true },`).join('\n')
  const sdkSetup = `        var avatar = root.GetComponent<VRCAvatarDescriptor>();
        var fxIndex = FindFxLayer(avatar);
        var existing = fxIndex >= 0 && avatar.customizeAnimationLayers && !avatar.baseAnimationLayers[fxIndex].isDefault
            ? avatar.baseAnimationLayers[fxIndex].animatorController : null;
        var toggles = new VRCExpressionParameters.Parameter[] {
${toggles}
        }.Where(toggle => toggle != null).ToArray();
        bool fxConflict = existing is AnimatorController current &&
            current.parameters.Any(parameter => toggles.Any(toggle => toggle.name == parameter.name));
        bool copied = false;
        var controller = toggles.Length > 0 ? CreateFxController(fxConflict ? null : existing, out copied) : null;
`
  const installFx = spec.useModularAvatar
    ? '        InstallModularAvatar(root, controller);'
    : '        InstallSdkFx(avatar, fxIndex, !existing || copied, controller, toggles);'

  return `#if VRC_SDK_VRCSDK3
using UnityEditor;
using UnityEngine;
using VRC.Dynamics;
using VRC.SDK3.Dynamics.Constraint.Components;
${hasToggles ? 'using UnityEditor.Animations;\n' : ''}${hasToggles && !spec.useModularAvatar ? 'using System.Linq;\nusing VRC.SDK3.Avatars.Components;\nusing VRC.SDK3.Avatars.ScriptableObjects;\n' : ''}
public static class ${className}
{
    [MenuItem("Tools/VR Forge/${stem}/Constraint Setup")]
    public static void Setup()
    {
        var root = Selection.activeTransform;
        if (!root || EditorUtility.IsPersistent(root)) { Debug.LogError("シーンのアバターのルートを選択してください。"); return; }
        Undo.SetCurrentGroupName("VR Forge Constraint Setup");
        int group = Undo.GetCurrentGroup();
${targets.join('\n')}
${hasToggles ? spec.useModularAvatar ? `        var controller = ${synced.map(({ target }) => `${target} != null`).join(' || ')} ? CreateFxController() : null;\n` : sdkSetup : ''}${lines.join('\n')}
${hasToggles ? `        if (controller != null)
        {
            ${spec.useModularAvatar ? '' : 'if (!copied) '}controller.RemoveLayer(0);
    ${installFx}
            EditorUtility.SetDirty(controller);
            AssetDatabase.SaveAssets();
        }
` : ''}
        Undo.CollapseUndoOperations(group);
        EditorUtility.SetDirty(root.gameObject);
        Debug.Log("VR Forge: Constraint Setup (${report.constraintCount} constraints, PC ${report.pcRank} / Quest ${report.questRank})");
    }

    static Transform FindTarget(Transform root, string path)
    {
        if (path == ".") return root;
        var found = root.Find(path);
        if (!found) {
            Debug.LogWarning("対象パスが見つからないため Constraint をスキップします: " + path, root);
            return null;
        }
        return found;
    }

    static void Configure(Transform root, VRCConstraintBase constraint, bool isActive, float globalWeight,
        bool freezeToWorld, bool solveInLocalSpace,
        string[] sourcePaths, float[] weights)
    {
        constraint.IsActive = isActive;
        constraint.GlobalWeight = globalWeight;
        constraint.FreezeToWorld = freezeToWorld;
        constraint.SolveInLocalSpace = solveInLocalSpace;
        constraint.Locked = true;
        constraint.Sources.Clear();
        for (int i = 0; i < sourcePaths.Length; i++)
        {
            var sourcePath = sourcePaths[i];
            var source = string.IsNullOrEmpty(sourcePath) || sourcePath == "." ? root
                : sourcePath.StartsWith("/") ? null : root.Find(sourcePath);
            if (!source) {
                Debug.LogWarning("ソースパスが見つかりません: " + sourcePath, constraint);
                continue;
            }
            constraint.Sources.Add(new VRCConstraintSource { SourceTransform = source, Weight = i < weights.Length ? weights[i] : 1f });
        }
        constraint.ApplyConfigurationChanges();
    }

    // SDK 3.7.6 lacks the instance method. Newer SDKs prefer it over this extension.
    static void ApplyConfigurationChanges(this VRCConstraintBase constraint)
    {
        var update = typeof(VRCConstraintBase).GetMethod("RequestFullNativeUpdate", System.Type.EmptyTypes);
        if (update == null) throw new System.MissingMethodException("VRCConstraintBase.RequestFullNativeUpdate");
        update.Invoke(constraint, null);
    }
${hasLookAt ? `
    static void ConfigureLookAtAxes(VRCLookAtConstraint constraint, bool x, bool y, bool z)
    {
        var serialized = new SerializedObject(constraint);
        var rotationX = serialized.FindProperty("AffectsRotationX");
        var rotationY = serialized.FindProperty("AffectsRotationY");
        var rotationZ = serialized.FindProperty("AffectsRotationZ");
        if (rotationX == null || rotationY == null || rotationZ == null) {
            if (!x || !y || !z)
                Debug.LogWarning("この SDK の VRCLookAtConstraint は軸ロックに対応していません。軸ロックが必要な場合は Aim を使用してください。", constraint);
            return;
        }
        rotationX.boolValue = x;
        rotationY.boolValue = y;
        rotationZ.boolValue = z;
        serialized.ApplyModifiedProperties();
    }
` : ''}${hasToggles ? fxHelpers(stem, spec.useModularAvatar) : ''}${hasToggles && spec.useModularAvatar ? modularAvatarHelpers(stem, spec) : ''}}
#endif
`
}

export function generateConstraintBundle(input: ConstraintDesignSpec): GeneratedFile[] {
  const analyzed = analyze(input)
  const { report } = analyzed
  if (report.errors.length || report.status === 'over') {
    throw new RangeError(report.errors.join('\n') || '同期パラメータが 256 bit を超えています。')
  }
  const normalized = analyzed.spec
  const stem = unityPackageStem(normalized.avatarName, 'Constraints')
  const mode = normalized.useModularAvatar ? 'Modular Avatar' : 'SDK3 直接'

  const rows = normalized.constraints.map((entry, i) => {
    const sources = entry.sources.map(item => `${item.sourcePath} (${item.weight})`).join(', ')
    const toggle = entry.syncedToggle ? `${entry.paramName}${entry.defaultOn ? ' ON' : ' OFF'}` : 'なし'
    return `| ${i + 1} | ${entry.name.replace(/[|\r\n]/g, ' ')} | ${VRC_CONSTRAINT_COMPONENTS[entry.type]} | ${entry.targetPath.replace(/[|\r\n]/g, ' ')} | ${entry.globalWeight} | ${entry.nestingDepth} | ${entry.freezeToWorld ? 'ON' : 'OFF'} | ${sources.replace(/[|\r\n]/g, ' ')} | ${toggle} |`
  }).join('\n')

  const readme = `# VRC Constraint 設計（${stem}）

1. VCC で VRChat Avatars SDK 3.7 以降（VRC Constraints 対応）を導入し、シーンを複製します。${normalized.useModularAvatar ? 'Modular Avatar も導入します。' : 'Modular Avatar を使わない場合は SDK3 のコンポーネントとパラメータを直接設定します。'}
2. パッケージをインポートするか、ZIP の中身を Editor フォルダーごと Assets に配置します。直接配置の場合は Unity の再コンパイルを待ちます。
3. Hierarchy でアバターのルートを選択し、Unity メニュー Tools → VR Forge → ${stem} → Constraint Setup を実行します。対象 Transform に ${Object.values(VRC_CONSTRAINT_COMPONENTS).join(' / ')} を追加し、Sources・GlobalWeight・FreezeToWorld・SolveInLocalSpace・Locked を設定します。
   ソースは選択したルートからの相対パスで指定します。空欄または「.」はルート自身を指します。見つからなかったソースは Console に警告が出ます。LookAt の軸ロックに SDK が対応していない場合は Aim を使用してください。
4. Build & Test で Constraint の追従先・重み・ローカル空間・同期トグルの挙動を確認します。

## Constraint 一覧
| # | 名前 | コンポーネント | 対象パス | GlobalWeight | Depth | FreezeToWorld | ソース | 同期トグル |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows}

## 設定
- 統合方式: ${mode}
- Constraint 数: ${report.constraintCount}
- 最大 Depth: ${report.maxDepth}
- 同期ビット: ${report.syncedBits} / ${report.limitBits} bit（Bool 1 bit x ユニークな有効 paramName）
- 推定ランク: PC ${report.pcRank} / Quest ${report.questRank}

## PC / Quest ランク目安
[VRChat 公式 Performance Ranks](https://creators.vrchat.com/avatars/avatar-performance-ranking-system/) の PC / Mobile 基準です。

${formatRankLimits().map(note => '- ' + note).join('\n')}

## Modular Avatar 連携
${normalized.useModularAvatar
    ? `同期トグルがある場合はアバター直下に ${stem}_MA_Constraints を作成し、MA Merge Animator と MA Parameters を設定します。手動設定が必要な場合は同じ子オブジェクトに両コンポーネントを追加します。${maGuide} 同期を有効にするため Local Only はオフにします。`
    : `同期トグルがある場合は生成した FX と Parameters を Avatar Descriptor に接続します。既存の AnimatorController がある場合は複製してレイヤーを追加します。自動接続できない場合は Console を確認してください。${sdkGuide}`}

## 同期・OSC テスト
同期トグルごとに FX レイヤーと ON / OFF クリップが生成されます。FreezeToWorld を指定した Constraint は FreezeToWorld、それ以外は IsActive が切り替わります。同期トグルは Bool パラメータとして 256 bit 上限にカウントされます。OSC ライブテストでは /avatar/parameters/<paramName> に Bool を送信して ON/OFF を確認できます。FreezeToWorld は Parent / Position での利用を推奨し、Scale / Aim / LookAt では警告が表示されます。
`
  const manifest = {
    ...normalized,
    constraintCount: report.constraintCount,
    maxDepth: report.maxDepth,
    pcRank: report.pcRank,
    questRank: report.questRank,
    syncedBits: report.syncedBits,
    limitBits: report.limitBits,
    remainingBits: report.remainingBits,
    warnings: report.warnings,
  }
  return [
    { filename: `Editor/VRForgeConstraintSetup_${stem}.cs`, language: 'csharp', content: setupScript(normalized, stem, report) },
    { filename: `VRForgeConstraints_${stem}.json`, language: 'json', content: JSON.stringify(manifest, null, 2) },
    { filename: `README_${stem}_Constraints.md`, language: 'markdown', content: readme },
  ]
}

export function buildConstraintOscPad(spec: ConstraintDesignSpec): OscGimmickPad {
  const raw = (spec && typeof spec === 'object' ? spec : {}) as Partial<ConstraintDesignSpec>
  const avatarName = trimmedString(raw.avatarName)
  const constraints = Array.isArray(raw.constraints) ? raw.constraints : []
  const controls: OscGimmickControl[] = []
  const seen = new Set<string>()
  for (const entry of constraints) {
    if (!entry || typeof entry !== 'object' || entry.syncedToggle !== true) continue
    const paramName = trimmedString(entry.paramName)
    if (!paramName || !paramNamePattern.test(paramName) || reservedParams.has(paramName) || seen.has(paramName)) continue
    seen.add(paramName)
    const defaultValue = entry.defaultOn === true ? 1 : 0
    const id = trimmedString(entry.id) || paramName
    const name = trimmedString(entry.name) || paramName
    controls.push({
      id,
      menuLabel: name,
      paramName,
      kind: 'toggle',
      paramType: 'Bool',
      optionCount: 2,
      defaultValue,
      value: defaultValue,
      synced: true,
      address: '/avatar/parameters/' + paramName,
    })
  }
  return { avatarName, controls }
}
