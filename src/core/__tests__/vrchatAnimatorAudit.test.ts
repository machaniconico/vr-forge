import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatAnimatorAuditPanel } from '../../features/calculators/VrchatAnimatorAuditPanel'
import { quoteCSharp } from '../csharp'
import { safeName } from '../safeName'
import { unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import {
  VRCHAT_ANIMATOR_PRESETS, evaluateVrchatAnimatorAudit, generateVrchatAnimatorBundle,
  normalizeVrchatAnimatorInput, type VrchatAnimatorAuditInput,
} from '../vrchatAnimatorAudit'

const preset = VRCHAT_ANIMATOR_PRESETS[0]
const noOptimizations = {
  unifyWriteDefaults: false, convertTogglesToDirectBlendTree: false, compressIntToBool: false, trimUnusedMaParameters: false,
}
const input = (patch: Partial<VrchatAnimatorAuditInput> = {}): VrchatAnimatorAuditInput => ({
  ...preset, id: undefined, label: undefined, avatarName: 'AuditAvatar', writeDefaultsMode: 'all-off',
  baseLayers: 5, totalStates: 40, anyStateTransitions: 4, blendTreeCount: 2,
  maMergedControllers: 1, maExtraLayersPerController: 2,
  syncedBoolCount: 8, syncedIntCount: 1, syncedFloatCount: 1, maExtraSyncedBits: 8,
  optimize: { ...noOptimizations }, ...patch,
})

describe('VRChat Animator and Modular Avatar audit', () => {
  it('evaluates all four presets with finite Before / After metrics and reductions', () => {
    expect(VRCHAT_ANIMATOR_PRESETS.map(item => item.label)).toEqual([
      '標準アバター（WD OFF 統一）', '衣装 5 着フル装備（MA 多数・WD 混在）',
      '表情・ギミック過密アバター（256 bit 超過）', 'Quest 軽量イベント用アバター',
    ])
    for (const item of VRCHAT_ANIMATOR_PRESETS) {
      const report = evaluateVrchatAnimatorAudit(item)
      for (const result of [report.before, report.after]) {
        for (const value of [result.effectiveLayers, result.effectiveStates, result.anyStateTransitions,
          result.totalSyncedBits, result.estimatedEvalCostMs, result.questEstimatedEvalCostMs]) {
          expect(Number.isFinite(value)).toBe(true)
          expect(value).toBeGreaterThanOrEqual(0)
        }
        expect(['ok', 'warn', 'over']).toContain(result.status)
      }
      for (const reduction of Object.values(report.reductions)) {
        expect(Number.isFinite(reduction.percent)).toBe(true)
        expect(reduction.percent).toBeLessThanOrEqual(100)
      }
    }
  })

  it('detects mixed Write Defaults and resolves it only when unification is enabled', () => {
    const mixed = evaluateVrchatAnimatorAudit(input({
      writeDefaultsMode: 'mixed', optimize: { ...noOptimizations, unifyWriteDefaults: true },
    }))
    expect(mixed.before).toMatchObject({ wdMixed: true, status: 'warn' })
    expect(mixed.before.metricStatuses.writeDefaults).toBe('warn')
    expect(mixed.after).toMatchObject({ wdMixed: false })
    expect(mixed.after.metricStatuses.writeDefaults).toBe('ok')
    expect(mixed.warnings).toContain('Before: Write Defaults ON / OFF が混在（要注意）')
    expect(mixed.warnings.some(warning => warning.startsWith('After: Write Defaults'))).toBe(false)

    const unchanged = evaluateVrchatAnimatorAudit(input({ writeDefaultsMode: 'mixed' }))
    expect(unchanged.after.wdMixed).toBe(true)
    expect(unchanged.after.status).toBe('warn')
  })

  it('changes all-on Write Defaults to all-off in the After estimate and Markdown', () => {
    const raw = input({ writeDefaultsMode: 'all-on', optimize: { ...noOptimizations, unifyWriteDefaults: true } })
    const report = evaluateVrchatAnimatorAudit(raw)
    expect(report.after.writeDefaultsMode).toBe('all-off')
    expect(generateVrchatAnimatorBundle(raw, report)[1].content).toContain('WD ON 統一 → WD OFF 統一')
  })

  it.each([
    [192, 'warn', '要注意'], [256, 'warn', '要注意'], [257, 'over', '予算超過'],
  ] as const)('classifies %i synced bits as %s with a matching warning label', (bits, status, label) => {
    const report = evaluateVrchatAnimatorAudit(input({ syncedBoolCount: bits, syncedIntCount: 0, syncedFloatCount: 0, maExtraSyncedBits: 0 }))
    expect(report.before.totalSyncedBits).toBe(bits)
    expect(report.before.metricStatuses.totalSyncedBits).toBe(status)
    expect(report.before.status).toBe(status)
    expect(report.warnings.length).toBeGreaterThan(0)
    expect(report.warnings).toContain(`Before: 同期パラメータ ${bits} bit / 上限 256 bit（${label}）`)
  })

  it('reduces layers, AnyState and sync bits using the selected After optimizations', () => {
    const report = evaluateVrchatAnimatorAudit(input({
      writeDefaultsMode: 'mixed', baseLayers: 6, totalStates: 100, anyStateTransitions: 40, blendTreeCount: 4,
      maMergedControllers: 5, maExtraLayersPerController: 4,
      syncedBoolCount: 40, syncedIntCount: 4, syncedFloatCount: 4, maExtraSyncedBits: 96,
      optimize: { unifyWriteDefaults: true, convertTogglesToDirectBlendTree: true, compressIntToBool: true, trimUnusedMaParameters: true },
    }))
    expect(report.before).toMatchObject({ effectiveLayers: 26, effectiveStates: 140, anyStateTransitions: 40, totalSyncedBits: 200 })
    expect(report.after).toMatchObject({ effectiveLayers: 11, effectiveStates: 70, anyStateTransitions: 0, totalSyncedBits: 76, wdMixed: false })
    expect(report.reductions.anyStateTransitions.percent).toBe(100)
    expect(report.reductions.totalSyncedBits.percent).toBe(62)
    expect(report.after.estimatedEvalCostMs).toBeLessThan(report.before.estimatedEvalCostMs)
    expect(report.after.questEstimatedEvalCostMs).toBeLessThan(report.before.questEstimatedEvalCostMs)
  })

  it('normalizes NaN, Infinity, negatives and fractional counts without throwing', () => {
    const normalized = normalizeVrchatAnimatorInput({
      avatarName: '  Broken Avatar  ', writeDefaultsMode: 'unknown', baseLayers: -5, totalStates: 3.6,
      anyStateTransitions: Infinity, blendTreeCount: NaN, maMergedControllers: -1,
      maExtraLayersPerController: 2.5, syncedBoolCount: NaN, syncedIntCount: -8,
      syncedFloatCount: 1.4, maExtraSyncedBits: Infinity,
      optimize: { unifyWriteDefaults: 'true', compressIntToBool: true },
    })
    expect(normalized).toMatchObject({
      avatarName: 'Broken Avatar', writeDefaultsMode: 'mixed', baseLayers: 0, totalStates: 4,
      anyStateTransitions: 0, blendTreeCount: 0, maMergedControllers: 0, maExtraLayersPerController: 3,
      syncedBoolCount: 0, syncedIntCount: 0, syncedFloatCount: 1, maExtraSyncedBits: 0,
      optimize: { ...noOptimizations, compressIntToBool: true },
    })
    for (const value of [null, undefined, false, Symbol('bad'), [], { toString() { throw new Error('coerced') } }]) {
      expect(() => evaluateVrchatAnimatorAudit(value)).not.toThrow()
    }
  })

  it('returns zero for a zero baseline and exactly 100 percent for a fully removed metric', () => {
    const empty = evaluateVrchatAnimatorAudit(input({
      baseLayers: 0, totalStates: 0, anyStateTransitions: 0, blendTreeCount: 0,
      maMergedControllers: 0, maExtraLayersPerController: 0,
      syncedBoolCount: 0, syncedIntCount: 0, syncedFloatCount: 0, maExtraSyncedBits: 0,
    }))
    expect(empty.reductions.effectiveLayers).toEqual({ before: 0, after: 0, amount: 0, percent: 0 })
    expect(empty.reductions.estimatedEvalCostMs.percent).toBe(0)
    const removed = evaluateVrchatAnimatorAudit(input({
      syncedBoolCount: 0, syncedIntCount: 0, syncedFloatCount: 0, maExtraSyncedBits: 40,
      optimize: { ...noOptimizations, trimUnusedMaParameters: true },
    }))
    expect(removed.reductions.totalSyncedBits).toEqual({ before: 40, after: 0, amount: 40, percent: 100 })
  })
})

describe('VRChat Animator audit exports', () => {
  it('uses real UnityEditor.Animations APIs and escapes the generated C#', () => {
    const avatarName = '12 / <雪> "animator"\\\r\n\t\u0085mid\u2028next\u2029end'
    const report = evaluateVrchatAnimatorAudit(input({ avatarName }))
    const [script, markdown, json] = generateVrchatAnimatorBundle(report.input, report)
    const stem = safeName(avatarName)
    expect([script.filename, markdown.filename, json.filename]).toEqual([
      `Editor/VRForge_${stem}_AnimatorAudit.cs`, `VRForge_${stem}_AnimatorAudit.md`, `VRForge_${stem}_AnimatorAudit.json`,
    ])
    expect(script.content).toMatch(/^#if UNITY_EDITOR[\s\S]*#endif\n$/)
    expect(script.content).toContain('private const string AvatarName = ' + quoteCSharp(avatarName) + ';')
    for (const api of ['AnimatorController', 'AnimatorControllerLayer', 'ChildAnimatorState', 'ChildAnimatorStateMachine',
      'state.writeDefaultValues', 'stateMachine.anyStateTransitions', 'controller.parameters']) {
      expect(script.content).toContain(api)
    }
    expect(script.content).toContain('Selection.objects.OfType<AnimatorController>()')
    expect(script.content).toContain('File.WriteAllText')
    expect(script.content).not.toContain('NaN')
    expect(markdown.content).toContain('## Before / After 比較')
    expect(markdown.content).toContain('&lt;')
    expect(JSON.parse(json.content)).toMatchObject({ input: report.input, before: report.before, after: report.after })
  })

  it('reports mixed Write Defaults across the selected controllers in the generated C#', () => {
    const [script] = generateVrchatAnimatorBundle(input())
    const code = script.content.replace(/\s+/g, ' ')
    expect(code).toContain([
      'int totalWdOn = 0; int totalWdOff = 0;',
      'foreach (var controller in controllers) {',
      'AuditController(controller, lines, out var wdOn, out var wdOff);',
      'totalWdOn += wdOn; totalWdOff += wdOff; }',
      'if (totalWdOn > 0 && totalWdOff > 0) {',
      'lines.Add("WARNING: 選択コントローラー間で Write Defaults (ON/OFF) が混在しています（合計 ON=" + totalWdOn +',
      '", OFF=" + totalWdOff + "）");',
    ].join(' '))
    expect(code).toContain('bool mixed = wdOn > 0 && wdOff > 0;')
    expect(code).toContain('controllerWdOn = wdOn; controllerWdOff = wdOff;')
  })

  it('packages the audit script and both reports under Assets/VRForge', () => {
    const report = evaluateVrchatAnimatorAudit(preset)
    const files = generateVrchatAnimatorBundle(report.input, report)
    const pkg = buildUnityPackage(files.map(({ filename, content }) => unityEntry({ relativePath: filename, content })), {
      rootFolder: 'Assets/VRForge/AnimatorAudit/StandardAvatar',
    })
    expect(pkg.manifest.map(item => item.assetPath)).toEqual(files.map(file => 'Assets/VRForge/AnimatorAudit/StandardAvatar/' + file.filename))
    expect(pkg.manifest[0].assetPath).toContain('/Editor/VRForge_StandardAvatar_AnimatorAudit.cs')
  })

  it('renders the meter, warning icons, comparisons and all exports during SSR', () => {
    const html = renderToStaticMarkup(createElement(VrchatAnimatorAuditPanel, { initialPresetId: 'five-outfits-mixed' }))
    for (const text of ['衣装 5 着フル装備（MA 多数・WD 混在）', '同期パラメータ 256 bit 使用率',
      'Before → After 指標比較', 'PC 推定評価コスト', 'Quest 推定評価コスト', 'Write Defaults',
      '.unitypackage 保存', 'Editor C# 保存', 'Markdown 保存', 'JSON 保存',
      'Editor/VRForge_FiveOutfitAvatar_AnimatorAudit.cs', 'VRForge_FiveOutfitAvatar_AnimatorAudit.json']) {
      expect(html).toContain(text)
    }
    expect(html).toContain('role="meter"')
    expect(html).toContain('lucide-triangle-alert')
    expect(html.match(/aria-hidden="true"/g)?.length).toBeGreaterThan(0)
    expect(html.match(/class="primary"/g)).toHaveLength(1)
    expect(html).not.toMatch(/#[0-9a-fA-F]{6}/)
  })
})
