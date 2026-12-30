import { markdownText } from './content'
import { quoteCSharp } from './csharp'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'

export type VrchatWriteDefaultsMode = 'all-off' | 'all-on' | 'mixed'
export type VrchatAnimatorAuditStatus = 'ok' | 'warn' | 'over'

export interface VrchatAnimatorOptimizations {
  unifyWriteDefaults: boolean
  convertTogglesToDirectBlendTree: boolean
  compressIntToBool: boolean
  trimUnusedMaParameters: boolean
}

export interface VrchatAnimatorAuditInput {
  id?: string
  label?: string
  avatarName: string
  writeDefaultsMode: VrchatWriteDefaultsMode
  baseLayers: number
  totalStates: number
  anyStateTransitions: number
  blendTreeCount: number
  maMergedControllers: number
  maExtraLayersPerController: number
  syncedBoolCount: number
  syncedIntCount: number
  syncedFloatCount: number
  maExtraSyncedBits: number
  optimize: VrchatAnimatorOptimizations
}

export const VRCHAT_ANIMATOR_STATUS_LABELS = { ok: '予算内', warn: '要注意', over: '予算超過' } as const
export const VRCHAT_WRITE_DEFAULTS_LABELS: Readonly<Record<VrchatWriteDefaultsMode, string>> = {
  'all-off': 'WD OFF 統一', 'all-on': 'WD ON 統一', mixed: 'WD ON / OFF 混在',
}
export const VRCHAT_ANIMATOR_LIMITS = {
  layersWarn: 16,
  layersLimit: 32,
  statesWarn: 128,
  statesLimit: 256,
  anyStateWarn: 32,
  anyStateLimit: 64,
  syncedBitsWarn: 192,
  syncedBitsLimit: 256,
  pcEvalCostWarnMs: 0.5,
  pcEvalCostLimitMs: 1,
  questEvalCostWarnMs: 1,
  questEvalCostLimitMs: 2,
} as const

const allOptimize: VrchatAnimatorOptimizations = {
  unifyWriteDefaults: true,
  convertTogglesToDirectBlendTree: true,
  compressIntToBool: true,
  trimUnusedMaParameters: true,
}

export const VRCHAT_ANIMATOR_PRESETS: readonly (VrchatAnimatorAuditInput & { id: string; label: string })[] = [
  {
    id: 'standard-wd-off', label: '標準アバター（WD OFF 統一）', avatarName: 'StandardAvatar', writeDefaultsMode: 'all-off',
    baseLayers: 5, totalStates: 48, anyStateTransitions: 8, blendTreeCount: 4,
    maMergedControllers: 1, maExtraLayersPerController: 2,
    syncedBoolCount: 12, syncedIntCount: 2, syncedFloatCount: 2, maExtraSyncedBits: 8,
    optimize: { ...allOptimize },
  },
  {
    id: 'five-outfits-mixed', label: '衣装 5 着フル装備（MA 多数・WD 混在）', avatarName: 'FiveOutfitAvatar', writeDefaultsMode: 'mixed',
    baseLayers: 6, totalStates: 160, anyStateTransitions: 72, blendTreeCount: 8,
    maMergedControllers: 5, maExtraLayersPerController: 4,
    syncedBoolCount: 40, syncedIntCount: 4, syncedFloatCount: 4, maExtraSyncedBits: 96,
    optimize: { ...allOptimize },
  },
  {
    id: 'dense-expressions-over', label: '表情・ギミック過密アバター（256 bit 超過）', avatarName: 'DenseGimmickAvatar', writeDefaultsMode: 'mixed',
    baseLayers: 10, totalStates: 420, anyStateTransitions: 150, blendTreeCount: 24,
    maMergedControllers: 8, maExtraLayersPerController: 6,
    syncedBoolCount: 80, syncedIntCount: 12, syncedFloatCount: 12, maExtraSyncedBits: 128,
    optimize: { ...allOptimize },
  },
  {
    id: 'quest-light-event', label: 'Quest 軽量イベント用アバター', avatarName: 'QuestEventAvatar', writeDefaultsMode: 'all-off',
    baseLayers: 4, totalStates: 32, anyStateTransitions: 4, blendTreeCount: 6,
    maMergedControllers: 1, maExtraLayersPerController: 1,
    syncedBoolCount: 8, syncedIntCount: 0, syncedFloatCount: 1, maExtraSyncedBits: 0,
    optimize: { ...allOptimize },
  },
]

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const optionalText = (value: unknown) => typeof value === 'string' ? value.trim() || undefined : undefined
const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback
const count = (value: unknown, max: number) => Math.round(Math.max(0, Math.min(max, finite(value, 0))))
const choice = <T>(value: unknown, options: readonly T[], fallback: T) =>
  options.find(option => option === value) ?? fallback
const round = (value: number, digits = 3) => {
  const factor = 10 ** digits
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * factor) / factor
  return Object.is(rounded, -0) ? 0 : rounded
}

export function normalizeVrchatAnimatorInput(raw: unknown): VrchatAnimatorAuditInput {
  const input = record(raw)
  const optimize = record(input.optimize)
  const id = optionalText(input.id)
  const label = optionalText(input.label)
  return {
    ...(id ? { id } : {}),
    ...(label ? { label } : {}),
    avatarName: optionalText(input.avatarName) ?? 'VRChatAvatar',
    writeDefaultsMode: choice(input.writeDefaultsMode, ['all-off', 'all-on', 'mixed'] as const, 'mixed'),
    baseLayers: count(input.baseLayers, 256),
    totalStates: count(input.totalStates, 100000),
    anyStateTransitions: count(input.anyStateTransitions, 100000),
    blendTreeCount: count(input.blendTreeCount, 100000),
    maMergedControllers: count(input.maMergedControllers, 1024),
    maExtraLayersPerController: count(input.maExtraLayersPerController, 256),
    syncedBoolCount: count(input.syncedBoolCount, 4096),
    syncedIntCount: count(input.syncedIntCount, 4096),
    syncedFloatCount: count(input.syncedFloatCount, 4096),
    maExtraSyncedBits: count(input.maExtraSyncedBits, 1000000),
    optimize: {
      unifyWriteDefaults: optimize.unifyWriteDefaults === true,
      convertTogglesToDirectBlendTree: optimize.convertTogglesToDirectBlendTree === true,
      compressIntToBool: optimize.compressIntToBool === true,
      trimUnusedMaParameters: optimize.trimUnusedMaParameters === true,
    },
  }
}

function optimizedInput(input: VrchatAnimatorAuditInput): VrchatAnimatorAuditInput {
  const convert = input.optimize.convertTogglesToDirectBlendTree
  return {
    ...input,
    writeDefaultsMode: input.optimize.unifyWriteDefaults ? 'all-off' : input.writeDefaultsMode,
    totalStates: convert ? Math.max(0, input.totalStates - input.anyStateTransitions) : input.totalStates,
    anyStateTransitions: convert ? 0 : input.anyStateTransitions,
    blendTreeCount: convert && input.anyStateTransitions > 0
      ? input.blendTreeCount + Math.max(1, input.maMergedControllers) : input.blendTreeCount,
    maExtraLayersPerController: convert ? Math.min(1, input.maExtraLayersPerController) : input.maExtraLayersPerController,
    syncedBoolCount: input.optimize.compressIntToBool
      ? input.syncedBoolCount + input.syncedIntCount : input.syncedBoolCount,
    syncedIntCount: input.optimize.compressIntToBool ? 0 : input.syncedIntCount,
    maExtraSyncedBits: input.optimize.trimUnusedMaParameters ? 0 : input.maExtraSyncedBits,
  }
}

function statusFor(value: number, warn: number, limit: number): VrchatAnimatorAuditStatus {
  return value > limit ? 'over' : value >= warn ? 'warn' : 'ok'
}

function estimate(input: VrchatAnimatorAuditInput) {
  const effectiveLayers = input.baseLayers + input.maMergedControllers * input.maExtraLayersPerController
  const effectiveStates = input.totalStates + input.maMergedControllers * input.maExtraLayersPerController * 2
  const totalSyncedBits = input.syncedBoolCount + (input.syncedIntCount + input.syncedFloatCount) * 8
    + input.maExtraSyncedBits
  const wdMixed = input.writeDefaultsMode === 'mixed'
  const wdMultiplier = wdMixed ? 1.15 : 1
  const estimatedEvalCostMs = round((effectiveLayers * 0.015 + effectiveStates * 0.002
    + input.anyStateTransitions * 0.01 + input.blendTreeCount * 0.003 + totalSyncedBits * 0.0001) * wdMultiplier)
  const questEstimatedEvalCostMs = round((effectiveLayers * 0.04 + effectiveStates * 0.006
    + input.anyStateTransitions * 0.025 + input.blendTreeCount * 0.008 + totalSyncedBits * 0.00025) * wdMultiplier)
  const metricStatuses = {
    effectiveLayers: statusFor(effectiveLayers, VRCHAT_ANIMATOR_LIMITS.layersWarn, VRCHAT_ANIMATOR_LIMITS.layersLimit),
    effectiveStates: statusFor(effectiveStates, VRCHAT_ANIMATOR_LIMITS.statesWarn, VRCHAT_ANIMATOR_LIMITS.statesLimit),
    anyStateTransitions: statusFor(input.anyStateTransitions, VRCHAT_ANIMATOR_LIMITS.anyStateWarn, VRCHAT_ANIMATOR_LIMITS.anyStateLimit),
    totalSyncedBits: statusFor(totalSyncedBits, VRCHAT_ANIMATOR_LIMITS.syncedBitsWarn, VRCHAT_ANIMATOR_LIMITS.syncedBitsLimit),
    estimatedEvalCostMs: statusFor(estimatedEvalCostMs, VRCHAT_ANIMATOR_LIMITS.pcEvalCostWarnMs, VRCHAT_ANIMATOR_LIMITS.pcEvalCostLimitMs),
    questEstimatedEvalCostMs: statusFor(questEstimatedEvalCostMs, VRCHAT_ANIMATOR_LIMITS.questEvalCostWarnMs, VRCHAT_ANIMATOR_LIMITS.questEvalCostLimitMs),
    writeDefaults: statusFor(wdMixed ? 1 : 0, 1, 2),
  }
  const statuses = Object.values(metricStatuses)
  const status: VrchatAnimatorAuditStatus = statuses.includes('over') ? 'over' : statuses.includes('warn') ? 'warn' : 'ok'
  const warnings: string[] = []
  const addWarning = (metric: keyof typeof metricStatuses, label: string) => {
    const metricStatus = metricStatuses[metric]
    if (metricStatus !== 'ok') warnings.push(`${label}（${VRCHAT_ANIMATOR_STATUS_LABELS[metricStatus]}）`)
  }
  addWarning('effectiveLayers', `実効レイヤー数 ${effectiveLayers} / 設計上限 ${VRCHAT_ANIMATOR_LIMITS.layersLimit}`)
  addWarning('effectiveStates', `実効ステート数 ${effectiveStates} / 設計上限 ${VRCHAT_ANIMATOR_LIMITS.statesLimit}`)
  addWarning('anyStateTransitions', `AnyState 遷移 ${input.anyStateTransitions} / 設計上限 ${VRCHAT_ANIMATOR_LIMITS.anyStateLimit}`)
  addWarning('totalSyncedBits', `同期パラメータ ${totalSyncedBits} bit / 上限 ${VRCHAT_ANIMATOR_LIMITS.syncedBitsLimit} bit`)
  addWarning('estimatedEvalCostMs', `PC 推定 Animator 評価 ${estimatedEvalCostMs} ms / 設計上限 ${VRCHAT_ANIMATOR_LIMITS.pcEvalCostLimitMs} ms`)
  addWarning('questEstimatedEvalCostMs', `Quest 推定 Animator 評価 ${questEstimatedEvalCostMs} ms / 設計上限 ${VRCHAT_ANIMATOR_LIMITS.questEvalCostLimitMs} ms`)
  addWarning('writeDefaults', 'Write Defaults ON / OFF が混在')
  return {
    effectiveLayers, effectiveStates, anyStateTransitions: input.anyStateTransitions, blendTreeCount: input.blendTreeCount,
    totalSyncedBits, syncedBitUsagePercent: round(totalSyncedBits / VRCHAT_ANIMATOR_LIMITS.syncedBitsLimit * 100, 2),
    estimatedEvalCostMs, questEstimatedEvalCostMs, writeDefaultsMode: input.writeDefaultsMode, wdMixed, metricStatuses, status, warnings,
  }
}

export type VrchatAnimatorEstimate = ReturnType<typeof estimate>
export interface VrchatAnimatorReduction { before: number; after: number; amount: number; percent: number }
function reduction(before: number, after: number): VrchatAnimatorReduction {
  const percent = before <= 0 ? 0 : after <= 0 ? 100 : Math.round(((before - after) / before) * 10000) / 100
  return { before, after, amount: round(before - after), percent }
}
function compare(before: VrchatAnimatorEstimate, after: VrchatAnimatorEstimate) {
  return {
    effectiveLayers: reduction(before.effectiveLayers, after.effectiveLayers),
    effectiveStates: reduction(before.effectiveStates, after.effectiveStates),
    anyStateTransitions: reduction(before.anyStateTransitions, after.anyStateTransitions),
    totalSyncedBits: reduction(before.totalSyncedBits, after.totalSyncedBits),
    estimatedEvalCostMs: reduction(before.estimatedEvalCostMs, after.estimatedEvalCostMs),
    questEstimatedEvalCostMs: reduction(before.questEstimatedEvalCostMs, after.questEstimatedEvalCostMs),
  }
}

export const vrchatAnimatorAuditAssumption =
  '実効レイヤー数は基本レイヤーに MA Merge Animator ごとの追加レイヤーを加算し、追加レイヤーは 2 ステートと仮定します。'
  + 'Direct BlendTree 化は AnyState トグルと対応ステートを削除し、MA 追加レイヤーを統合ごとに 1 つへまとめる設計推定です。'
  + 'int の bool 化は真偽値として使っている int に限り 8 bit から 1 bit へ、未使用 MA Parameters の削除は追加同期ビットを 0 へそれぞれ仮定します。'
  + 'WD 混在時は評価コストを 15% 増しとし、PC / Quest の ms は実測ではなく設計比較用の推定です。256 bit は VRChat の同期上限、その他の閾値は VR Forge の設計予算です。'
  + '最終判断は Unity Editor 監査と実機 Profiler の結果を優先してください。'

export function evaluateVrchatAnimatorAudit(raw: unknown) {
  const input = normalizeVrchatAnimatorInput(raw)
  const optimized = optimizedInput(input)
  const before = estimate(input)
  const after = estimate(optimized)
  const reductions = compare(before, after)
  const warnings = [
    ...before.warnings.map(warning => 'Before: ' + warning),
    ...after.warnings.map(warning => 'After: ' + warning),
  ]
  const recommendations: string[] = []
  if (before.wdMixed && !input.optimize.unifyWriteDefaults) {
    recommendations.push('FX / Gesture / Action と MA 統合先の Write Defaults を方針どちらかに統一し、見た目の回帰を確認してください。')
  }
  if (before.anyStateTransitions > 0 && !input.optimize.convertTogglesToDirectBlendTree) {
    recommendations.push('単純なトグルは Direct BlendTree へ置き換え、AnyState 遷移の全ステート評価を減らしてください。')
  }
  if (input.syncedIntCount > 0 && !input.optimize.compressIntToBool) {
    recommendations.push('真偽値だけを保持する同期 int を bool へ置き換え、1 パラメータあたり 7 bit を削減してください。')
  }
  if (input.maExtraSyncedBits > 0 && !input.optimize.trimUnusedMaParameters) {
    recommendations.push('MA Parameters と Expression Parameters の参照を照合し、未使用の同期パラメータを削除してください。')
  }
  if (after.totalSyncedBits > VRCHAT_ANIMATOR_LIMITS.syncedBitsLimit) {
    recommendations.push('最適化後も 256 bit を超えています。ローカルパラメータ化、bool ビットマスク、ギミック分割を適用してください。')
  }
  if (after.effectiveStates > VRCHAT_ANIMATOR_LIMITS.statesLimit || after.effectiveLayers > VRCHAT_ANIMATOR_LIMITS.layersLimit) {
    recommendations.push('衣装・表情・ギミックを用途別アバターへ分割し、同時に有効化する Animator 構造を減らしてください。')
  }
  recommendations.push('生成した Editor C# で選択中の AnimatorController を監査し、MA 統合後の実値と Profiler 計測を記録してください。')
  return { input, optimized, before, after, reductions, status: after.status, warnings, recommendations, assumption: vrchatAnimatorAuditAssumption }
}

export type VrchatAnimatorAuditReport = ReturnType<typeof evaluateVrchatAnimatorAudit>

function buildMarkdown(report: VrchatAnimatorAuditReport) {
  const name = markdownText(report.input.avatarName.replace(/[\u0085\u2028\u2029]/g, ' '))
  const { before, after, reductions } = report
  return [
    `# ${name} の Animator・Modular Avatar 監査`,
    '', `Write Defaults: ${VRCHAT_WRITE_DEFAULTS_LABELS[before.writeDefaultsMode]} → ${VRCHAT_WRITE_DEFAULTS_LABELS[after.writeDefaultsMode]}`,
    `総合判定: ${VRCHAT_ANIMATOR_STATUS_LABELS[before.status]} → ${VRCHAT_ANIMATOR_STATUS_LABELS[after.status]}`,
    '', '## Before / After 比較', '', '| 指標 | Before | After | 削減量 | 削減率 |', '| --- | ---: | ---: | ---: | ---: |',
    `| 実効レイヤー数 | ${before.effectiveLayers} | ${after.effectiveLayers} | ${reductions.effectiveLayers.amount} | ${reductions.effectiveLayers.percent}% |`,
    `| 実効ステート数 | ${before.effectiveStates} | ${after.effectiveStates} | ${reductions.effectiveStates.amount} | ${reductions.effectiveStates.percent}% |`,
    `| AnyState 遷移 | ${before.anyStateTransitions} | ${after.anyStateTransitions} | ${reductions.anyStateTransitions.amount} | ${reductions.anyStateTransitions.percent}% |`,
    `| 同期パラメータ | ${before.totalSyncedBits} bit | ${after.totalSyncedBits} bit | ${reductions.totalSyncedBits.amount} bit | ${reductions.totalSyncedBits.percent}% |`,
    `| PC 推定評価コスト | ${before.estimatedEvalCostMs} ms | ${after.estimatedEvalCostMs} ms | ${reductions.estimatedEvalCostMs.amount} ms | ${reductions.estimatedEvalCostMs.percent}% |`,
    `| Quest 推定評価コスト | ${before.questEstimatedEvalCostMs} ms | ${after.questEstimatedEvalCostMs} ms | ${reductions.questEstimatedEvalCostMs.amount} ms | ${reductions.questEstimatedEvalCostMs.percent}% |`,
    '', '## 警告', '', ...(report.warnings.length ? report.warnings.map(warning => '- ' + warning) : ['- 警告はありません。']),
    '', '## 改善アクション', '', ...report.recommendations.map(action => '- [ ] ' + action),
    '', '## 試算条件', '', report.assumption, '',
  ].join('\n')
}

function generateAuditScript(report: VrchatAnimatorAuditReport, stem: string) {
  const className = 'VRForge_' + stem + '_AnimatorAudit'
  return `#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.Animations;
using UnityEngine;

public static class ${className}
{
    private const string AvatarName = ${quoteCSharp(report.input.avatarName)};

    [MenuItem("VRForge/Animator/Audit ${stem}")]
    public static void Audit()
    {
        var controllers = Selection.objects.OfType<AnimatorController>().Distinct().ToArray();
        var lines = new List<string> { "[VRForge] " + AvatarName + " Animator / Write Defaults 監査" };
        if (controllers.Length == 0)
        {
            lines.Add("WARNING: Project ウィンドウで FX / Gesture / Action の AnimatorController を選択してください。");
        }
        int totalWdOn = 0;
        int totalWdOff = 0;
        foreach (var controller in controllers)
        {
            AuditController(controller, lines, out var wdOn, out var wdOff);
            totalWdOn += wdOn;
            totalWdOff += wdOff;
        }
        if (totalWdOn > 0 && totalWdOff > 0)
        {
            lines.Add("WARNING: 選択コントローラー間で Write Defaults (ON/OFF) が混在しています（合計 ON=" + totalWdOn +
                ", OFF=" + totalWdOff + "）");
        }
        var reportText = string.Join("\\n", lines);
        Debug.Log(reportText);
        var path = EditorUtility.SaveFilePanel("VRForge Animator 監査レポート", "",
            "VRForge_${stem}_AnimatorAudit.txt", "txt");
        if (!string.IsNullOrEmpty(path)) File.WriteAllText(path, reportText + "\\n");
    }

    private static void AuditController(AnimatorController controller, List<string> lines, out int controllerWdOn, out int controllerWdOff)
    {
        int states = 0;
        int wdOn = 0;
        int wdOff = 0;
        int anyState = 0;
        var visited = new HashSet<AnimatorStateMachine>();

        void Visit(AnimatorStateMachine stateMachine)
        {
            if (!visited.Add(stateMachine)) return;
            anyState += stateMachine.anyStateTransitions.Length;
            foreach (ChildAnimatorState child in stateMachine.states)
            {
                states++;
                if (child.state.writeDefaultValues) wdOn++;
                else wdOff++;
                lines.Add("State " + child.state.name + ": WriteDefaults=" +
                    (child.state.writeDefaultValues ? "ON" : "OFF"));
            }
            foreach (ChildAnimatorStateMachine child in stateMachine.stateMachines)
            {
                Visit(child.stateMachine);
            }
        }

        foreach (AnimatorControllerLayer layer in controller.layers)
        {
            if (layer.stateMachine != null) Visit(layer.stateMachine);
        }
        bool mixed = wdOn > 0 && wdOff > 0;
        lines.Add("Controller " + controller.name + ": Layers=" + controller.layers.Length +
            ", States=" + states + ", WD ON=" + wdOn + ", WD OFF=" + wdOff +
            ", Mixed=" + mixed + ", AnyStateTransitions=" + anyState);
        if (mixed) lines.Add("WARNING: Write Defaults ON / OFF が混在しています: " + controller.name);
        foreach (var parameter in controller.parameters)
        {
            lines.Add("Parameter " + parameter.name + ": Type=" + parameter.type);
        }
        lines.Add("ParameterCount=" + controller.parameters.Length);
        controllerWdOn = wdOn;
        controllerWdOff = wdOff;
    }
}
#endif
`
}

export function generateVrchatAnimatorBundle(raw: unknown, report = evaluateVrchatAnimatorAudit(raw)): GeneratedFile[] {
  const stem = safeName(report.input.avatarName)
  return [
    { filename: 'Editor/VRForge_' + stem + '_AnimatorAudit.cs', language: 'csharp', content: generateAuditScript(report, stem) },
    { filename: 'VRForge_' + stem + '_AnimatorAudit.md', language: 'markdown', content: buildMarkdown(report) },
    { filename: 'VRForge_' + stem + '_AnimatorAudit.json', language: 'json', content: JSON.stringify({
      ...report, limits: VRCHAT_ANIMATOR_LIMITS,
    }, null, 2) + '\n' },
  ]
}
