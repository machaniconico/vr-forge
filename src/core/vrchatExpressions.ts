import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'

export const VISEME_NAMES = ['sil', 'PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'ih', 'oh', 'ou'] as const

const vowels: Record<string, string[]> = {
  aa: ['a', 'あ', 'fclmtha'], ih: ['i', 'い', 'fclmthi'], ou: ['u', 'う', 'fclmthu'],
  E: ['え', 'fclmthe', 'ee'], oh: ['o', 'お', 'fclmtho'],
}

function key(name: string) {
  return name.normalize('NFKC').toLowerCase().replace(/[\s_.:-]+/g, '')
}

export function detectVisemeCoverage(morphNames: readonly string[]) {
  const names = new Map(morphNames.map(name => [key(name), name]))
  const matched: Record<string, string | null> = {}
  const missing: string[] = []
  for (const id of VISEME_NAMES) {
    const v = id.toLowerCase()
    const candidates = ['vrcv' + v, 'viseme' + v, v, ...(vowels[id] ?? [])]
    matched[id] = candidates.map(alias => names.get(alias)).find(Boolean) ?? null
    if (!matched[id]) missing.push(id)
  }
  return { matched, coverageCount: VISEME_NAMES.length - missing.length, total: VISEME_NAMES.length, missing }
}

export const EXPRESSION_PRESETS = [
  { id: 'neutral', label: '中立', aliases: ['neutral', '中立'] },
  { id: 'joy', label: '笑顔', aliases: ['joy', 'happy', 'smile', '笑顔', '笑い'] },
  { id: 'angry', label: '怒り', aliases: ['angry', 'anger', '怒り'] },
  { id: 'sorrow', label: '悲しみ', aliases: ['sorrow', 'sad', 'sadness', '悲しみ'] },
  { id: 'surprised', label: '驚き', aliases: ['surprised', 'surprise', '驚き'] },
  { id: 'fun', label: 'ウィンク', aliases: ['fun', 'relaxed', 'wink', 'winkleft', 'winkl', 'winkright', 'winkr', 'ウィンク'] },
  { id: 'blink', label: 'まばたき', aliases: ['blink', 'まばたき', '瞬き'] },
] as const

export type ExpressionPresetId = typeof EXPRESSION_PRESETS[number]['id']

// Prefer a complete expression over layering individual facial movements on top of it.
const parts = {
  neutral: {},
  joy: { mouthsmile: 1, cheeksquint: 0.5 },
  angry: { browdown: 1, mouthpress: 0.5 },
  sorrow: { mouthfrown: 1, browinnerup: 0.65 },
  surprised: { jawopen: 0.75, eyewide: 1, browinnerup: 0.8, browouterup: 0.8 },
  fun: {},
  blink: { eyeblink: 1, blink: 1 },
}

export function matchExpressionPreset(morphNames: readonly string[], presetId: ExpressionPresetId): Record<string, number> {
  const preset = EXPRESSION_PRESETS.find(p => p.id === presetId)!
  const names = morphNames.map(name => [name, key(name).replace(/^(?:fclall|fcleye|vrm|expression|blendshape)/, '')] as const)
  for (const alias of preset.aliases) {
    const match = names.find(([, id]) => id === alias)
    if (match) return { [match[0]]: 1 }
  }
  if (presetId === 'fun') {
    const eyes = names.filter(([, id]) => /^(?:eye)?blink(?:left|right|l|r)$/.test(id))
    const wink = eyes.find(([, id]) => /(?:left|l)$/.test(id)) ?? eyes[0]
    if (wink) return { [wink[0]]: 1 }
  }
  const weights = new Map<string, number>()
  const components = new Map(Object.entries(parts[presetId]))
  for (const [name, id] of names) {
    const weight = components.get(id) ?? components.get(id.replace(/(?:left|right|l|r)$/, ''))
    if (weight) weights.set(name, weight)
  }
  if (!weights.size) {
    const fallback = { joy: 'ih', surprised: 'aa', fun: 'E', sorrow: 'ou', angry: 'oh', neutral: '', blink: '' }[presetId]
    const viseme = detectVisemeCoverage(morphNames).matched[fallback]
    if (viseme) weights.set(viseme, 0.6)
  }
  return Object.fromEntries(weights)
}

export type FxState = { name: string; gestureIndex: number; weights: Record<string, number> }

function literal(value: string) {
  return JSON.stringify(value).replace(/[\u0085\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

function editorScript(stem: string, states: FxState[]) {
  const shapes = [...new Set(states.flatMap(state => Object.keys(state.weights)))]
  const clips = states.map(({ name, gestureIndex, weights }) => {
    const values = shapes.map(shape => (Object.hasOwn(weights, shape) ? weights[shape] : 0) + 'f')
    return `        AddClip(${gestureIndex}, ${literal(name)}, new float[] { ${values.join(', ')} });`
  })
  return `using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;
using System.Collections.Generic;

public static class ${stem}_FxExpressionSetupEditor
{
    [MenuItem("VRForge/Expressions/${stem}/Generate FX Layer")]
    static void Generate()
    {
        var root = Selection.activeGameObject;
        if (!root) { Debug.LogError("Select the avatar root."); return; }
        var meshes = root.GetComponentsInChildren<SkinnedMeshRenderer>(true);
        string[] shapes = { ${shapes.map(literal).join(', ')} };
        var bindings = new List<(string path, int index)>();
        foreach (var mesh in meshes)
        {
            if (!mesh.sharedMesh) continue;
            for (int i = 0; i < shapes.Length; i++)
                if (mesh.sharedMesh.GetBlendShapeIndex(shapes[i]) >= 0)
                    bindings.Add((AnimationUtility.CalculateTransformPath(mesh.transform, root.transform), i));
        }
        if (bindings.Count == 0) { Debug.LogError("No matching BlendShapes."); return; }
        const bool writeDefaults = false;
        var path = AssetDatabase.GenerateUniqueAssetPath("Assets/${stem}_FX.controller");
        var controller = AnimatorController.CreateAnimatorControllerAtPath(path);
        controller.AddParameter("GestureLeft", AnimatorControllerParameterType.Int);
        controller.AddParameter("GestureRight", AnimatorControllerParameterType.Int);
        var layers = controller.layers;
        layers[0].name = "FX Expressions";
        controller.layers = layers;
        var machine = layers[0].stateMachine;
        var states = new Dictionary<int, AnimatorState>();

        void AddClip(int index, string label, float[] values)
        {
            var clip = new AnimationClip { name = index + "_" + label };
            AssetDatabase.AddObjectToAsset(clip, controller);
            // Key every controlled shape, including zeroes, for Write Defaults OFF.
            foreach (var binding in bindings)
                clip.SetCurve(binding.path, typeof(SkinnedMeshRenderer), "blendShape." + shapes[binding.index],
                    AnimationCurve.Constant(0f, 1f, values[binding.index]));
            var state = machine.AddState(clip.name, new Vector3(300, 60 * index, 0));
            state.motion = clip;
            state.writeDefaultValues = writeDefaults;
            states.Add(index, state);
            EditorUtility.SetDirty(clip);
        }
${clips.join('\n')}
        machine.defaultState = states[0];

        AnimatorStateTransition To(int index)
        {
            var t = machine.AddAnyStateTransition(states[index]);
            t.hasExitTime = false;
            t.duration = 0f;
            t.canTransitionToSelf = false;
            return t;
        }
        var idle = To(0);
        foreach (int index in states.Keys)
        {
            if (index == 0) continue;
            To(index).AddCondition(AnimatorConditionMode.Equals, index, "GestureRight");
            var left = To(index);
            left.AddCondition(AnimatorConditionMode.Equals, index, "GestureLeft");
            foreach (int right in states.Keys)
                if (right != 0) left.AddCondition(AnimatorConditionMode.NotEqual, right, "GestureRight");
            idle.AddCondition(AnimatorConditionMode.NotEqual, index, "GestureRight");
            idle.AddCondition(AnimatorConditionMode.NotEqual, index, "GestureLeft");
        }
        EditorUtility.SetDirty(controller);
        AssetDatabase.SaveAssets();
        EditorGUIUtility.PingObject(controller);
    }
}
`
}

export function buildFxExpressionState(avatarName: string, states: readonly FxState[],
  morphNames: readonly string[] = states.flatMap(state => Object.keys(state.weights))): GeneratedFile[] {
  const stem = unityPackageStem(avatarName, 'AvatarFX')
  const visemeCoverage = detectVisemeCoverage(morphNames)
  const slots = new Map<number, FxState>([[0, { name: '中立', gestureIndex: 0, weights: {} }]])
  for (const { name, gestureIndex, weights } of states) {
    if (!Number.isInteger(gestureIndex) || gestureIndex < 0 || gestureIndex > 7) throw new Error('ジェスチャーは 0〜7 で指定してください')
    const percentages = Object.entries(weights).map(([shape, value]) =>
      [shape, Number.isFinite(value) ? Math.min(1, Math.max(0, value)) * 100 : 0])
    slots.set(gestureIndex, { name, gestureIndex, weights: Object.fromEntries(percentages) })
  }
  const normalized = [...slots.values()]
  const data = { avatarName, parameters: ['GestureLeft', 'GestureRight'], writeDefaults: false, states: normalized, visemeCoverage }
  const guide = `# ${stem} の FX 表情設定

1. パッケージを Unity に読み込み、Hierarchy でアバターのルートを選択します。
2. VRForge/Expressions/${stem}/Generate FX Layer を実行します。
3. Assets に生成されたコントローラーを Avatar Descriptor の Playable Layers の FX に設定します。既存の FX がある場合は先にバックアップし、必要なレイヤーを統合してください。

GestureLeft と GestureRight は整数です。両手で指定すると右手が優先されます。Write Defaults は OFF です。空のスロットは制御対象をすべて 0 に戻します。

| 番号 | 表情 | BlendShape 数 |
| --- | --- | --- |
${normalized.map(s => `| ${s.gestureIndex} | ${s.name.replace(/[|\r\n]/g, ' ')} | ${Object.keys(s.weights).length} |`).join('\n')}

## リップシンク対応（${visemeCoverage.coverageCount} / 15）

Avatar Descriptor の LipSync で割り当てを確認してください。口形を表情でも使用する場合は干渉に注意してください。

${VISEME_NAMES.map(id => `- [${visemeCoverage.matched[id] ? 'x' : ' '}] ${id}　${visemeCoverage.matched[id] ?? '未検出'}`).join('\n')}
`
  return [
    { filename: stem + '_FxExpressionSetupEditor.cs', language: 'csharp', content: editorScript(stem, normalized) },
    { filename: stem + '_FxExpressions.json', language: 'json', content: JSON.stringify(data, null, 2) },
    { filename: stem + '_FxExpressionsGuide.md', language: 'markdown', content: guide },
  ]
}
