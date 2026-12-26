import { quoteCSharp as quote } from './csharp'
import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'

type Item = { id: string; label: string }
export type OutfitVariant = Item & { objectPaths: string[] }
export type MaterialSwapVariant = Item & { materialAssetPath: string }
export type MaterialSwapGroup = Item & {
  paramName: string
  rendererPath: string
  materialSlot: number
  variants: MaterialSwapVariant[]
}
export type AccessoryToggleItem = Item & {
  paramName: string
  objectPath: string
  defaultOn: boolean
  saved: boolean
  synced: boolean
}
export type OutfitSwapSpec = {
  avatarName: string
  useModularAvatar: boolean
  outfitParamName: string
  outfits: OutfitVariant[]
  materialSwaps: MaterialSwapGroup[]
  accessories: AccessoryToggleItem[]
  defaultOutfitIndex: number
  saved: boolean
  synced: boolean
}

const defaults = { useModularAvatar: true, outfitParamName: 'OutfitIndex', defaultOutfitIndex: 0, saved: true, synced: true }
const outfits = [
  { id: 'dress', label: 'ワンピース', objectPaths: ['Outfits/Dress', 'Shoes/Boots'] },
  { id: 'casual', label: 'カジュアル', objectPaths: ['Outfits/Casual', 'Shoes/Sneakers'] },
  { id: 'winter', label: '冬服', objectPaths: ['Outfits/Coat', 'Shoes/Boots'] },
]
function colors(id: string, label: string, rendererPath: string, count = 2): MaterialSwapGroup {
  return { id, label, rendererPath, paramName: id + 'Color', materialSlot: 0,
    variants: ['Black', 'White', 'Blue'].slice(0, count).map((color, i) => ({
      id: id + color, label: ['黒', '白', '青'][i], materialAssetPath: `Assets/Materials/${id}_${color}.mat`,
    })) }
}
const hat = { id: 'hat', label: '帽子', paramName: 'Hat', objectPath: 'Accessories/Hat', defaultOn: false, saved: true, synced: true }
export const OUTFIT_SWAP_PRESETS: OutfitSwapSpec[] = [
  { ...defaults, avatarName: '着せ替え 3衣装 + カラー変更（MA 統合）', outfits,
    materialSwaps: [colors('Dress', 'ワンピース', 'Outfits/Dress/Mesh', 3)],
    accessories: [hat, { ...hat, id: 'glasses', label: 'メガネ', paramName: 'Glasses', objectPath: 'Accessories/Glasses', defaultOn: true }] },
  { ...defaults, avatarName: 'カラー＆マテリアルスワップ（Quest 対応）', outfits: outfits.slice(0, 2),
    materialSwaps: [colors('Hair', '髪', 'Hair/Mesh'), colors('Eyes', '瞳', 'Body')], accessories: [hat] },
  { ...defaults, avatarName: '軽量衣装切替（SDK3 直接）', useModularAvatar: false, outfits: outfits.slice(0, 2),
    materialSwaps: [], accessories: [hat] },
]

function parameters(spec: OutfitSwapSpec) {
  const int = (name: string, defaultValue = 0) => ({
    name, valueType: 'Int', defaultValue, saved: spec.saved, networkSynced: spec.synced,
  })
  return [
    ...(spec.outfits.length >= 2 ? [int(spec.outfitParamName, spec.defaultOutfitIndex)] : []),
    ...spec.materialSwaps.filter(g => g.variants.length >= 2).map(g => int(g.paramName)),
    ...spec.accessories.map(a => ({ name: a.paramName, valueType: 'Bool', defaultValue: Number(a.defaultOn),
      saved: a.saved, networkSynced: a.synced })),
  ]
}

function normalizeRelativePath(path: string): string {
  return path.replace(/^[\s/]+|[\s/]+$/g, '')
}

function normalizePaths(spec: OutfitSwapSpec): OutfitSwapSpec {
  return {
    ...spec,
    outfits: spec.outfits.map(o => ({ ...o, objectPaths: o.objectPaths.map(normalizeRelativePath) })),
    materialSwaps: spec.materialSwaps.map(g => ({ ...g, rendererPath: normalizeRelativePath(g.rendererPath) })),
    accessories: spec.accessories.map(a => ({ ...a, objectPath: normalizeRelativePath(a.objectPath) })),
  }
}

export function evaluateOutfitSwap(spec: OutfitSwapSpec) {
  return evaluateNormalizedOutfitSwap(normalizePaths(spec))
}

function evaluateNormalizedOutfitSwap(spec: OutfitSwapSpec) {
  const { outfits, accessories, materialSwaps, defaultOutfitIndex } = spec
  const errors: string[] = []
  const warnings: string[] = []
  const names = new Set<string>()
  function parameter(name: string, field: string) {
    if (!name || /[\s\p{Cc}\p{Cf}]/u.test(name)) errors.push(field + 'のパラメータ名を空白・制御文字なしで入力してください。')
    else if (names.has(name)) errors.push('パラメータ名が重複しています。' + name)
    names.add(name)
  }
  if (!spec.avatarName.trim()) errors.push('アバター名を入力してください。')
  if (!outfits.length && !materialSwaps.length && !accessories.length) errors.push('衣装・マテリアル・小物を追加してください。')
  if (outfits.length === 1 || outfits.length > 256) errors.push('衣装は 2〜256 着で設定してください。')
  if (!Number.isInteger(defaultOutfitIndex) || defaultOutfitIndex < 0 || defaultOutfitIndex >= Math.max(1, outfits.length))
    errors.push('初期衣装を選び直してください。')
  if (outfits.length) parameter(spec.outfitParamName, '衣装')
  const activePaths = new Set(outfits.flatMap(o => o.objectPaths))
  outfits.forEach((o, i) => {
    if (!o.objectPaths.length || o.objectPaths.some(p => !p)) errors.push(`衣装 ${i + 1} の相対パスを入力してください。`)
  })
  const slots = new Set<string>()
  let choices = outfits.length
  materialSwaps.forEach((g, i) => {
    const field = `マテリアル ${i + 1}`
    parameter(g.paramName, field)
    if (!g.rendererPath) errors.push(field + ' の Renderer パスを入力してください。')
    if (!Number.isInteger(g.materialSlot) || g.materialSlot < 0 || g.materialSlot > 2147483647)
      errors.push(field + ' のスロットは 0 以上の整数にしてください。')
    const key = g.rendererPath + ':' + g.materialSlot
    if (slots.has(key)) errors.push(field + ' の Renderer とスロットが重複しています。')
    slots.add(key)
    choices += g.variants.length
    if (g.variants.length < 2 || g.variants.length > 256) errors.push(field + ' の候補は 2〜256 個にしてください。')
    g.variants.forEach((v, j) => {
      if (!v.materialAssetPath.trim()) errors.push(`${field} の候補 ${j + 1} に .mat パスを入力してください。`)
    })
  })
  accessories.forEach((a, i) => {
    const field = `小物 ${i + 1}`
    parameter(a.paramName, field)
    if (!a.objectPath) errors.push(field + ' の相対パスを入力してください。')
    else if (activePaths.has(a.objectPath)) errors.push(field + ' の表示対象が他の切替と重複しています。')
    activePaths.add(a.objectPath)
  })
  const syncedBits = parameters(spec).reduce((sum, p) => sum + (!p.networkSynced ? 0 : p.valueType === 'Bool' ? 1 : 8), 0)
  const menuControlCount = choices + accessories.length
  const menuPageCount = menuControlCount ? Math.max(1, Math.ceil((menuControlCount - 1) / 7)) : 0
  const questCompatible = choices <= 16
  if (syncedBits >= 224) warnings.push('同期容量の残りが少なくなっています。既存のパラメータも合算してください。')
  if (menuControlCount > 8) warnings.push(`メニューを「次へ」で ${menuPageCount} ページに分割します。`)
  if (!questCompatible) warnings.push('衣装とマテリアルの合計が 16 を超えています。Quest 向けには候補を減らしてください。')
  const status = syncedBits > 256 ? 'over' : warnings.length || errors.length ? 'warn' : 'ok'
  return { syncedBits, limitBits: 256, remainingBits: 256 - syncedBits, menuControlCount, menuPageCount,
    status, errors, warnings, questCompatible, notes: ['同期量はこのセットのみ。Quest 判定は候補数に基づく目安です。'] } as const
}

const wiring = 'MA Merge Animator に FX.controller（FX、Absolute、Match Avatar Write Defaults オフ）、MA Menu Installer に Menu1.asset を指定し、MA Parameters に Parameters.asset の各項目を名前・型・初期値・Saved・Local Only（同期の逆）まで転記してください。'
const sdk = 'Avatar Descriptor の Playable Layers → FX に FX.controller、Expressions → Menu に Menu1.asset、Parameters に Parameters.asset を指定してください。既存設定がある場合は先に統合してください。'

function modularAvatar(stem: string) {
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

    static void Install(Transform root, AnimatorController fx, VRCExpressionsMenu menu, VRCExpressionParameters parameters)
    {
        var child = new GameObject("${stem}_MA_OutfitSwap");
        Undo.RegisterCreatedObjectUndo(child, "Install Outfit Swap");
        child.transform.SetParent(root, false);
        var merge = FindMA("nadena.dev.modular_avatar.core.ModularAvatarMergeAnimator");
        var installer = FindMA("nadena.dev.modular_avatar.core.ModularAvatarMenuInstaller");
        var config = FindMA("nadena.dev.modular_avatar.core.ModularAvatarParameters");
        const string manual = ${quote(wiring + ' MA を使わない場合は ' + sdk)};
        if (merge == null || installer == null || config == null) {
            Debug.LogWarning("Modular Avatar が見つかりません。MA 導入後、この子に " + manual, child);
            return;
        }
        try {
            var animator = Undo.AddComponent(child, merge);
            Set(animator, "animator", fx);
            Set(animator, "layerType", "FX");
            Set(animator, "pathMode", "Absolute");
            Set(animator, "matchAvatarWriteDefaults", false);
            Set(Undo.AddComponent(child, installer), "menuToAppend", menu);
            var component = Undo.AddComponent(child, config);
            var field = config.GetField("parameters");
            var list = (System.Collections.IList)System.Activator.CreateInstance(field.FieldType);
            var itemType = field.FieldType.GetGenericArguments()[0];
            foreach (var p in parameters.parameters) {
                var item = System.Activator.CreateInstance(itemType);
                Set(item, "nameOrPrefix", p.name);
                Set(item, "syncType", p.valueType.ToString());
                Set(item, "defaultValue", p.defaultValue);
                Set(item, "hasExplicitDefaultValue", true);
                Set(item, "saved", p.saved);
                Set(item, "localOnly", !p.networkSynced);
                list.Add(item);
            }
            field.SetValue(component, list);
            foreach (var part in child.GetComponents<Component>()) EditorUtility.SetDirty(part);
        } catch (System.Exception e) {
            Debug.LogWarning(e.Message + " " + manual, child);
        }
    }
`
}

function setup(spec: OutfitSwapSpec, stem: string, params: ReturnType<typeof parameters>) {
  const lines: string[] = []
  const paths = [...new Set(spec.outfits.flatMap(o => o.objectPaths))]
  let layer = 0
  function start() {
    lines.push(`        sm = Layer(fx, parameters.parameters[${layer++}]);`)
  }
  function state(label: string, index: number) {
    lines.push(`        clip = State(fx, sm, controls, parameters.parameters[${layer - 1}], ${quote(label)}, ${index});`)
  }
  function active(path: string, on: boolean) {
    lines.push(`        clip.SetCurve(${quote(path)}, typeof(GameObject), "m_IsActive", AnimationCurve.Constant(0, 1, ${Number(on)}));`)
  }
  if (spec.outfits.length) {
    start()
    spec.outfits.forEach((o, i) => {
      state(o.label, i)
      const included = new Set(o.objectPaths)
      paths.forEach(path => active(path, included.has(path)))
    })
  }
  for (const g of spec.materialSwaps) {
    start()
    g.variants.forEach((v, i) => {
      state(g.label + ' / ' + v.label, i)
      lines.push(`        Swap(clip, ${quote(g.rendererPath)}, ${g.materialSlot}, ${quote(v.materialAssetPath)});`)
    })
  }
  for (const a of spec.accessories) {
    start()
    state(a.label, 0)
    active(a.objectPath, false)
    state(a.label, 1)
    active(a.objectPath, true)
  }
  return `#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using VRC.SDK3.Avatars.ScriptableObjects;
using Control = VRC.SDK3.Avatars.ScriptableObjects.VRCExpressionsMenu.Control;

public static class ${stem}_OutfitSwapEditor
{
    [MenuItem("Tools/VR Forge/${stem}/Outfit Swap")]
    public static void Setup()
    {
        var root = Selection.activeTransform;
        if (!root || EditorUtility.IsPersistent(root)) { Debug.LogError("シーンのアバターのルートを選択してください。"); return; }
        var folder = AssetDatabase.GUIDToAssetPath(AssetDatabase.CreateFolder("Assets", "${stem}_OutfitSwap"));
        if (string.IsNullOrEmpty(folder)) return;
        var parameters = ScriptableObject.CreateInstance<VRCExpressionParameters>();
        parameters.parameters = new VRCExpressionParameters.Parameter[] {
${params.map(p => `            new VRCExpressionParameters.Parameter { name = ${quote(p.name)}, valueType = VRCExpressionParameters.ValueType.${p.valueType}, defaultValue = ${p.defaultValue}, saved = ${p.saved}, networkSynced = ${p.networkSynced} },`).join('\n')}
        };
        AssetDatabase.CreateAsset(parameters, folder + "/Parameters.asset");
        var fx = AnimatorController.CreateAnimatorControllerAtPath(folder + "/FX.controller");
        var controls = new List<Control>();
        AnimatorStateMachine sm;
        AnimationClip clip;
${lines.join('\n')}
        var first = NewMenu(folder, 1);
        var menu = first;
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
        ${spec.useModularAvatar ? 'Install(root, fx, first, parameters);' : `Debug.Log(${quote(sdk)});`}
        Debug.Log("VR Forge: " + folder);
    }

    static VRCExpressionsMenu NewMenu(string folder, int page)
    {
        var menu = ScriptableObject.CreateInstance<VRCExpressionsMenu>();
        menu.controls = new List<Control>();
        AssetDatabase.CreateAsset(menu, folder + "/Menu" + page + ".asset");
        return menu;
    }

    static AnimatorStateMachine Layer(AnimatorController fx, VRCExpressionParameters.Parameter p)
    {
        fx.AddParameter(new AnimatorControllerParameter {
            name = p.name, defaultInt = (int)p.defaultValue, defaultBool = p.defaultValue != 0,
            type = p.valueType == VRCExpressionParameters.ValueType.Int ? AnimatorControllerParameterType.Int : AnimatorControllerParameterType.Bool
        });
        fx.AddLayer("FX " + p.name);
        var layers = fx.layers;
        var layer = layers[layers.Length - 1];
        layer.defaultWeight = 1;
        fx.layers = layers;
        return layer.stateMachine;
    }

    static AnimationClip State(AnimatorController fx, AnimatorStateMachine sm, List<Control> controls,
                               VRCExpressionParameters.Parameter p, string label, int index)
    {
        bool toggle = p.valueType == VRCExpressionParameters.ValueType.Bool;
        if (!toggle || index == 1)
            controls.Add(new Control { name = label, type = Control.ControlType.Toggle,
                parameter = new Control.Parameter { name = p.name }, value = index });
        var state = sm.AddState("Option " + index);
        state.writeDefaultValues = false;
        if (index == p.defaultValue) sm.defaultState = state;
        var clip = new AnimationClip { name = p.name + "_" + index };
        AssetDatabase.AddObjectToAsset(clip, fx);
        EditorUtility.SetDirty(clip);
        state.motion = clip;
        var transition = sm.AddAnyStateTransition(state);
        transition.hasExitTime = false;
        transition.duration = 0;
        transition.canTransitionToSelf = false;
        transition.AddCondition(!toggle ? AnimatorConditionMode.Equals :
            (index == 1 ? AnimatorConditionMode.If : AnimatorConditionMode.IfNot), index, p.name);
        return clip;
    }

    static void Swap(AnimationClip clip, string rendererPath, int slot, string assetPath)
    {
        var material = AssetDatabase.LoadAssetAtPath<Material>(assetPath);
        if (!material) { Debug.LogWarning("Material が見つかりません: " + assetPath + " / " + rendererPath + " slot " + slot); return; }
        var binding = EditorCurveBinding.PPtrCurve(rendererPath, typeof(SkinnedMeshRenderer), "m_Materials.Array.data[" + slot + "]");
        AnimationUtility.SetObjectReferenceCurve(clip, binding, new[] { new ObjectReferenceKeyframe { time = 0, value = material } });
    }
${spec.useModularAvatar ? modularAvatar(stem) : ''}}
#endif
`
}

export function generateOutfitSwapBundle(input: OutfitSwapSpec): GeneratedFile[] {
  const spec = normalizePaths(input)
  const report = evaluateNormalizedOutfitSwap(spec)
  if (report.errors.length || report.status === 'over')
    throw new RangeError(report.errors.join('\n') || '同期パラメータが 256 bit を超えています。')
  const stem = unityPackageStem(spec.avatarName, 'OutfitSwap')
  const params = parameters(spec)
  const manifest = { ...spec, parameters: params, syncedBits: report.syncedBits, limitBits: report.limitBits }
  const guide = `# 衣装・マテリアル切替（${spec.useModularAvatar ? 'Modular Avatar' : 'SDK3 直接'}）

1. VCC で Avatars SDK を導入し、シーンを複製します。MA 統合なら Modular Avatar も導入します。
2. アバター直下からの相対パスを確認します。マテリアル本体は付属しません。Unity の Copy Path で Assets/Materials/Dress_Black.mat などのパスを取得し、ビルダーの各候補に指定します。SkinnedMeshRenderer のスロットは 0 始まりです。
3. パッケージをインポートするか、ZIP の中身を Editor フォルダーごと Assets に配置します。直接配置の場合は Unity の再コンパイルを待ちます。
4. Hierarchy でアバターのルートを選択し、Tools → VR Forge → ${stem} → Outfit Swap を実行します。Assets/${stem}_OutfitSwap（重複時は連番）に生成します。素材の警告が出たらパスを修正して再生成します。

## Modular Avatar で非破壊統合
MA モードでは子 ${stem}_MA_OutfitSwap に自動設定します。手動の場合はこの子に ${wiring}
再生成前に以前の生成用の子を外し、重複を避けます。

## SDK3 直接設定・MA 未導入時
${sdk} MA との二重登録は避けてください。

## 動作確認
Write Defaults OFF で全衣装の表示状態を各クリップに記録します。選択を解除すると値は 0 に戻ります。同期量はこのセットで ${report.syncedBits} / 256 bit です。既存分と合算し、SDK の Build & Test で衣装・色・小物の切替を確認します。
`
  return [
    { filename: stem + '_OutfitSwapEditor.cs', language: 'csharp', content: setup(spec, stem, params) },
    { filename: stem + '_outfit_swap_manifest.json', language: 'json', content: JSON.stringify(manifest, null, 2) },
    { filename: 'README_VRChat_OutfitSwap.md', language: 'markdown', content: guide },
  ]
}
