import { describe, expect, it } from 'vitest'
import { quoteCSharp } from '../csharp'
import { safeName } from '../safeName'
import {
  AUDIOLINK_BUDGETS, AUDIOLINK_PRESETS, AUDIOLINK_STATUS_LABELS, buildAudioLinkBudgetMarkdown,
  evaluateAudioLinkBudget, generateAudioLinkAuditScript, generateAudioLinkBudgetBundle,
  normalizeAudioLinkBudgetInput, type AudioLinkBudgetInput, type AudioLinkConfig,
  type AudioLinkFallbackOptions, type PostProcessConfig,
} from '../vrchatAudioLinkBudget'

const noAudio: AudioLinkConfig = {
  enabled: false,
  reactiveMaterials: 0,
  screenCoverageRatio: 0,
  themeColorsEnabled: false,
  chronoTensityEnabled: false,
  audioReactiveParticles: 0,
}

const noPost: PostProcessConfig = {
  bloom: false,
  bloomHighQuality: false,
  colorGrading: false,
  ambientOcclusion: false,
  depthOfField: false,
  motionBlur: false,
  realtimeShadowLights: 0,
}

const noFallback: AudioLinkFallbackOptions = {
  stripPostProcessOnQuest: false,
  useHalfRateAudioLink: false,
  disableHeavyVrEffects: false,
  downgradeBloomQuality: false,
}

const makeInput = (
  patch: Partial<AudioLinkBudgetInput> = {},
  audioPatch: Partial<AudioLinkConfig> = {},
  postPatch: Partial<PostProcessConfig> = {},
  fallbackPatch: Partial<AudioLinkFallbackOptions> = {},
): AudioLinkBudgetInput => ({
  worldName: 'TestWorld',
  target: 'pc',
  audioLink: { ...noAudio, ...audioPatch },
  postProcess: { ...noPost, ...postPatch },
  fallback: { ...noFallback, ...fallbackPatch },
  ...patch,
})

describe('VRChat AudioLink and post-process budgets', () => {
  it('exports the three presets and evaluates finite Before/After metrics for each', () => {
    expect(AUDIOLINK_PRESETS.map(p => p.name)).toEqual([
      'クラブ・音楽ステージ（PC 標準）',
      'クラブ・音楽ステージ（Quest 要フォールバック）',
      '軽量チルワールド（Quest 互換）',
    ])
    const reports = AUDIOLINK_PRESETS.map(p => evaluateAudioLinkBudget(p))
    expect(reports.map(r => r.status)).toEqual(['ok', 'ok', 'ok'])
    expect(reports[1].before.status).toBe('over')
    expect(reports[1].after.status).toBe('ok')
    expect(reports[1].after.gpuMs).toBeLessThan(reports[1].before.gpuMs)
    expect(reports[1].after.vramMb).toBeLessThan(reports[1].before.vramMb)
    expect(reports.filter(r => r.input.target === 'quest').every(r => r.questCompatibilityWarnings.length === 0)).toBe(true)
    for (const report of reports) {
      expect(report.errors).toEqual([])
      for (const value of [
        report.before.gpuMs, report.before.vramMb, report.after.gpuMs, report.after.vramMb,
        report.reductions.gpuMs.amount, report.reductions.gpuMs.percent,
        report.reductions.vramMb.amount, report.reductions.vramMb.percent,
        ...report.metrics.flatMap(m => [m.value, m.utilization, m.reduction.amount, m.reduction.percent]),
        ...report.breakdown.flatMap(row => [
          row.beforeGpuMs, row.afterGpuMs, row.beforeVramMb, row.afterVramMb,
        ]),
      ]) expect(Number.isFinite(value)).toBe(true)
      expect(report.recommendations.length).toBeGreaterThan(0)
      expect(report.fallbackChecklist.length).toBeGreaterThan(0)
    }
  })

  it('uses the documented PC and Quest limits', () => {
    expect(AUDIOLINK_BUDGETS.pc).toMatchObject({
      hz: 90, gpuMs: { limit: 3.5, warn: 2.8 }, vramMb: { limit: 96, warn: 72 },
    })
    expect(AUDIOLINK_BUDGETS.quest).toMatchObject({
      hz: 72, gpuMs: { limit: 1.8, warn: 1.4 }, vramMb: { limit: 24, warn: 18 },
    })
    expect(Object.keys(AUDIOLINK_STATUS_LABELS)).toEqual(['ok', 'warn', 'over'])
  })

  it('does not add fictional AudioLink load or savings when AudioLink is disabled', () => {
    const heavyDisabled = evaluateAudioLinkBudget(makeInput(
      { target: 'pc' },
      { enabled: false, reactiveMaterials: 500, screenCoverageRatio: 1, themeColorsEnabled: true, chronoTensityEnabled: true, audioReactiveParticles: 100 },
      { bloom: true, colorGrading: true },
      { useHalfRateAudioLink: false },
    ))
    const halfAttempt = evaluateAudioLinkBudget(makeInput(
      { target: 'pc' },
      { enabled: false, reactiveMaterials: 500, screenCoverageRatio: 1, themeColorsEnabled: true, chronoTensityEnabled: true, audioReactiveParticles: 100 },
      { bloom: true, colorGrading: true },
      { useHalfRateAudioLink: true, disableHeavyVrEffects: true, downgradeBloomQuality: true },
    ))
    for (const report of [heavyDisabled, halfAttempt]) {
      expect(report.before.components.audioLinkGpuMs).toBe(0)
      expect(report.before.components.audioLinkVramMb).toBe(0)
      expect(report.after.components.audioLinkGpuMs).toBe(0)
      expect(report.after.components.audioLinkVramMb).toBe(0)
      expect(report.after.gpuMs).toBe(report.before.gpuMs)
      expect(report.after.vramMb).toBe(report.before.vramMb)
      expect(report.reductions.gpuMs.amount).toBe(0)
      expect(report.recommendations.join('\n')).not.toContain('Half Rate')
      expect(report.recommendations.join('\n')).not.toContain('AudioLink 対応マテリアル数')
    }
    const minimalOff = evaluateAudioLinkBudget(makeInput({}, { enabled: false }))
    expect(minimalOff.after.gpuMs).toBe(0)
    expect(minimalOff.after.vramMb).toBe(0)
    expect(minimalOff.status).toBe('ok')
  })

  it.each([
    { lights: 15, gpuMs: 3.75, status: 'over' },
    { lights: 12, gpuMs: 3, status: 'warn' },
  ])('recommends baking shadow lights when $lights PC lights alone yield $status', ({ lights, gpuMs, status }) => {
    const report = evaluateAudioLinkBudget(makeInput({}, {}, { realtimeShadowLights: lights }))
    expect(report.budget.gpuMs.limit).toBe(3.5)
    expect(report.after.gpuMs).toBe(gpuMs)
    expect(report.status).toBe(status)
    expect(report.recommendations.join('\n')).not.toContain('現在の設定は目標内です')
    expect(report.recommendations).toContainEqual(expect.stringMatching(/リアルタイム影付きライト.*Baked/))
  })

  it.each([
    { particles: 0, status: 'ok', message: '現在の設定は目標内です' },
    { particles: 100, status: 'warn', message: '予算の警告しきい値を超えています' },
    { particles: 200, status: 'over', message: '予算の上限を超えています' },
  ])('reports $status when no specific optimization is suggested', ({ particles, status, message }) => {
    const report = evaluateAudioLinkBudget(makeInput(
      {}, { enabled: true, audioReactiveParticles: particles }, {}, { useHalfRateAudioLink: true },
    ))
    expect(report.status).toBe(status)
    expect(report.recommendations).toEqual([expect.stringContaining(message)])
    expect(report.recommendations[0]).toContain('Unity Profiler と VRChat 実機で追加負荷を確認')
  })

  it('reduces AudioLink GPU only when enabled and Half Rate is applied', () => {
    const audio = { enabled: true, reactiveMaterials: 20, screenCoverageRatio: 0.5, themeColorsEnabled: true, chronoTensityEnabled: true, audioReactiveParticles: 10 }
    const off = evaluateAudioLinkBudget(makeInput({}, audio, {}, { useHalfRateAudioLink: false }))
    const on = evaluateAudioLinkBudget(makeInput({}, audio, {}, { useHalfRateAudioLink: true }))
    expect(off.after.components.audioLinkVramMb).toBe(on.after.components.audioLinkVramMb)
    expect(on.after.components.audioLinkGpuMs).toBeLessThan(off.after.components.audioLinkGpuMs)
    expect(off.after.gpuMs).toBeGreaterThan(0)
  })

  it('ignores bloomHighQuality and bloom downgrade when bloom is disabled', () => {
    const low = evaluateAudioLinkBudget(makeInput({}, {}, { bloom: false, bloomHighQuality: false }))
    const high = evaluateAudioLinkBudget(makeInput({}, {}, { bloom: false, bloomHighQuality: true }))
    expect(high.after).toEqual(low.after)
    expect(high.before).toEqual(low.before)
    const downgrade = evaluateAudioLinkBudget(makeInput({}, {}, { bloom: false, bloomHighQuality: true }, { downgradeBloomQuality: true }))
    expect(downgrade.after).toEqual(low.after)
    expect(high.recommendations.join('\n')).not.toContain('Bloom を低品質')
    const hqOn = evaluateAudioLinkBudget(makeInput({}, {}, { bloom: true, bloomHighQuality: true }))
    const hqOff = evaluateAudioLinkBudget(makeInput({}, {}, { bloom: true, bloomHighQuality: false }))
    expect(hqOn.after.gpuMs).toBeGreaterThan(hqOff.after.gpuMs)
    expect(hqOn.after.vramMb).toBeGreaterThan(hqOff.after.vramMb)
    const downgraded = evaluateAudioLinkBudget(makeInput({}, {}, { bloom: true, bloomHighQuality: true }, { downgradeBloomQuality: true }))
    expect(downgraded.after.components.bloomGpuMs).toBe(hqOff.after.components.bloomGpuMs)
    expect(downgraded.after.components.bloomVramMb).toBe(hqOff.after.components.bloomVramMb)
  })

  it('blocks Quest post-processing until stripPostProcessOnQuest disables all passes', () => {
    const blocked = evaluateAudioLinkBudget(makeInput(
      { target: 'quest' },
      { enabled: true, reactiveMaterials: 8, screenCoverageRatio: 0.4 },
      { bloom: true, bloomHighQuality: true, colorGrading: true, ambientOcclusion: true, depthOfField: true, motionBlur: true },
      { stripPostProcessOnQuest: false },
    ))
    expect(blocked.questCompatibilityWarnings.length).toBeGreaterThan(0)
    expect(blocked.after.postProcessEnabled).toBe(true)
    expect(blocked.status).toBe('over')
    expect(blocked.recommendations.join('\n')).toContain('Post-Processing を無効化')

    const stripped = evaluateAudioLinkBudget(makeInput(
      { target: 'quest' },
      { enabled: true, reactiveMaterials: 8, screenCoverageRatio: 0.4 },
      { bloom: true, bloomHighQuality: true, colorGrading: true, ambientOcclusion: true, depthOfField: true, motionBlur: true },
      { stripPostProcessOnQuest: true },
    ))
    expect(stripped.after.postProcessEnabled).toBe(false)
    expect(stripped.questCompatibilityWarnings).toEqual([])
    expect(stripped.after.components.bloomGpuMs).toBe(0)
    expect(stripped.after.components.ambientOcclusionGpuMs).toBe(0)
    expect(stripped.status).toBe('ok')
  })

  it('warns about AO, DoF and Motion Blur on PC as VR comfort and load risks', () => {
    const report = evaluateAudioLinkBudget(makeInput(
      { target: 'pc' },
      {},
      { ambientOcclusion: true, depthOfField: true, motionBlur: true },
    ))
    expect(report.vrComfortWarnings.length).toBeGreaterThanOrEqual(3)
    const text = report.vrComfortWarnings.join('\n')
    expect(text).toContain('Ambient Occlusion')
    expect(text).toContain('Depth of Field')
    expect(text).toContain('Motion Blur')
    expect(report.status).not.toBe('ok')
    const disabled = evaluateAudioLinkBudget(makeInput(
      { target: 'pc' },
      {},
      { ambientOcclusion: true, depthOfField: true, motionBlur: true },
      { disableHeavyVrEffects: true },
    ))
    expect(disabled.after.postProcess.ambientOcclusion).toBe(false)
    expect(disabled.after.postProcess.depthOfField).toBe(false)
    expect(disabled.after.postProcess.motionBlur).toBe(false)
    expect(disabled.vrComfortWarnings).toEqual([])
    expect(disabled.status).toBe('ok')
  })

  it('does not recommend optimizations that have no effect on the current settings', () => {
    const report = evaluateAudioLinkBudget(makeInput(
      {},
      { enabled: false, reactiveMaterials: 0 },
      { bloom: false, bloomHighQuality: true },
      { stripPostProcessOnQuest: true, useHalfRateAudioLink: true, disableHeavyVrEffects: true, downgradeBloomQuality: true },
    ))
    const text = report.recommendations.join('\n')
    expect(text).not.toContain('Half Rate')
    expect(text).not.toContain('Bloom を低品質')
    expect(text).not.toContain('Post-Processing を無効化')
    expect(text).not.toContain('Ambient Occlusion / Depth of Field / Motion Blur')
    expect(text).toContain('Profiler')

    const heavyDisabledWithoutEffects = evaluateAudioLinkBudget(makeInput({}, {}, {}, { disableHeavyVrEffects: false }))
    expect(heavyDisabledWithoutEffects.recommendations.join('\n')).not.toContain('Ambient Occlusion / Depth of Field / Motion Blur')
    const active = evaluateAudioLinkBudget(makeInput(
      {},
      { enabled: true, reactiveMaterials: 4 },
      { bloom: true, bloomHighQuality: true },
      {},
    ))
    const activeText = active.recommendations.join('\n')
    expect(activeText).toContain('Half Rate')
    expect(activeText).toContain('Bloom を低品質')
  })

  it('clamps malformed, nullish, nonfinite, negative and out-of-range values without NaN', () => {
    const broken = {
      worldName: 123,
      target: 'mobile',
      audioLink: {
        enabled: 'yes', reactiveMaterials: NaN, screenCoverageRatio: Infinity,
        themeColorsEnabled: 1, chronoTensityEnabled: null, audioReactiveParticles: -5,
      },
      postProcess: {
        bloom: 'true', bloomHighQuality: 1, colorGrading: null, ambientOcclusion: 0,
        depthOfField: 'no', motionBlur: 2, realtimeShadowLights: Infinity,
      },
      fallback: {
        stripPostProcessOnQuest: 'yes', useHalfRateAudioLink: 1,
        disableHeavyVrEffects: null, downgradeBloomQuality: 0,
      },
    } as unknown as AudioLinkBudgetInput
    const report = evaluateAudioLinkBudget(broken)
    expect(report.errors.length).toBeGreaterThan(0)
    expect(report.input.worldName).toBe('')
    expect(report.input.target).toBe('quest')
    expect(report.input.audioLink).toEqual({
      enabled: false, reactiveMaterials: 0, screenCoverageRatio: 0,
      themeColorsEnabled: false, chronoTensityEnabled: false, audioReactiveParticles: 0,
    })
    expect(report.input.postProcess).toEqual({
      bloom: false, bloomHighQuality: false, colorGrading: false, ambientOcclusion: false,
      depthOfField: false, motionBlur: false, realtimeShadowLights: 0,
    })
    expect(report.input.fallback).toEqual(noFallback)
    for (const value of [
      report.before.gpuMs, report.before.vramMb, report.after.gpuMs, report.after.vramMb,
      ...report.metrics.flatMap(m => [m.value, m.utilization, m.reduction.amount, m.reduction.percent]),
      ...report.breakdown.flatMap(row => [row.beforeGpuMs, row.afterGpuMs, row.beforeVramMb, row.afterVramMb]),
    ]) expect(Number.isFinite(value)).toBe(true)

    const clamped = normalizeAudioLinkBudgetInput({
      ...makeInput({ target: 'pc' }),
      audioLink: { ...noAudio, enabled: true, reactiveMaterials: 99999, screenCoverageRatio: 4, audioReactiveParticles: -3 },
      postProcess: { ...noPost, realtimeShadowLights: 999 },
    })
    expect(clamped.target).toBe('pc')
    expect(clamped.audioLink.reactiveMaterials).toBe(1000)
    expect(clamped.audioLink.screenCoverageRatio).toBe(1)
    expect(clamped.audioLink.audioReactiveParticles).toBe(0)
    expect(clamped.postProcess.realtimeShadowLights).toBe(64)
    const nullish = evaluateAudioLinkBudget(null as unknown as AudioLinkBudgetInput)
    expect(nullish.errors.length).toBeGreaterThan(0)
    expect(nullish.status).toBe('ok')
    expect(nullish.before.gpuMs).toBe(0)
    expect(normalizeAudioLinkBudgetInput(null as unknown as AudioLinkBudgetInput)).toMatchObject({
      worldName: '', target: 'quest', audioLink: noAudio, postProcess: noPost, fallback: noFallback,
    })
  })

  it('builds Markdown with Before/After comparison, breakdown, checklist and escaped names', () => {
    const input = makeInput(
      { worldName: '12 / 雪 "world"\n|_*', target: 'quest' },
      { enabled: true, reactiveMaterials: 12, screenCoverageRatio: 0.5 },
      { bloom: true, bloomHighQuality: true, colorGrading: true, ambientOcclusion: true },
    )
    const report = evaluateAudioLinkBudget(input)
    const markdown = buildAudioLinkBudgetMarkdown(report)
    for (const heading of [
      '## Before / After 比較', '## AudioLink / ポストプロセス内訳',
      '## Quest 互換性・VR 酔い警告', '## Quest フォールバック手順', '## 改善提案',
    ]) expect(markdown).toContain(heading)
    expect(markdown).toContain('| 指標 | Before | After | 削減量 | 削減率 | 上限 | 警告 | 使用率 | 判定 |')
    expect(markdown).toContain('- [ ]')
    expect(markdown).toContain('Emission')
    expect(markdown).toContain('Lightmap')
    expect(markdown).toContain('12 / 雪 "world"')
    expect(markdown).not.toContain('undefined')
    expect(markdown).not.toContain('NaN')

    const errorsMarkdown = buildAudioLinkBudgetMarkdown(evaluateAudioLinkBudget({
      ...input, audioLink: { ...input.audioLink, reactiveMaterials: NaN },
    }))
    expect(errorsMarkdown).toContain('## 入力補正')
  })

  it('generates a Unity Editor audit script with selection roots, dedup and quoteCSharp escaping', () => {
    const name = '12 / 雪 "world"\\\r\n\t\u0085\u2028\u2029'
    const input = makeInput(
      { worldName: name, target: 'quest' },
      { enabled: true, reactiveMaterials: 3, screenCoverageRatio: 0.9 },
      { bloom: true, bloomHighQuality: true, ambientOcclusion: true, realtimeShadowLights: 2 },
    )
    const report = evaluateAudioLinkBudget(input)
    const script = generateAudioLinkAuditScript(report)
    expect(script.filename).toBe('Editor/VRForge_' + safeName(name) + '_AudioLinkAudit.cs')
    expect(script.language).toBe('csharp')
    expect(script.content).toMatch(/^#if UNITY_EDITOR[\s\S]*public static class VRForge_[A-Za-z0-9_]+_AudioLinkAudit/)
    expect(script.content).toContain('private const string WorldName = ' + quoteCSharp(name) + ';')
    expect(script.content).toContain('Selection.gameObjects')
    expect(script.content).toContain('var selectedRoots = Selection.gameObjects;')
    expect(script.content).toContain('var roots = selectedRoots.Length > 0 ? selectedRoots : sceneRoots;')
    expect(script.content).toContain('SceneManager.GetActiveScene().GetRootGameObjects()')
    expect(script.content).toContain('private const bool TargetQuest = true;')
    expect(script.content).toContain('private const bool AudioLinkEnabled = true;')
    expect(script.content).toContain('GpuLimitMs = ' + Math.fround(1.8).toString() + 'f;')
    expect(script.content).toContain('VramLimitMb = ' + Math.fround(24).toString() + 'f;')
    expect(script.content).toContain('new HashSet<GameObject>()')
    expect(script.content).toContain('audioLinkObjects.Add(component.gameObject);')
    expect(script.content).toContain('postProcessVolumeObjects.Add(component.gameObject);')
    expect(script.content).toContain('postProcessLayerObjects.Add(component.gameObject);')
    expect(script.content).toContain('audioLinkRendererObjects.Add(renderer.gameObject);')
    expect(script.content).toContain('shadowLightObjects.Add(light.gameObject);')
    expect(script.content).toContain('typeName == "AudioLink"')
    expect(script.content).toContain('typeName == "PostProcessVolume"')
    expect(script.content).toContain('typeName == "PostProcessLayer"')
    expect(script.content).toContain('LightShadows.None')
    expect(script.content).toContain('material.shader.name.IndexOf("AudioLink"')
    expect(script.content).toContain('Debug.Log(')
    expect(script.content).toContain('Debug.LogWarning(')
    expect(script.content).toContain('TargetQuest && postProcessVolumeObjects.Count > 0')
    expect(script.content).toContain('[MenuItem("VRForge/AudioLink/Audit VRForge_')
    expect(script.content).not.toMatch(/NaN|Infinity/)

    const files = generateAudioLinkBudgetBundle(report)
    expect(files.map(file => file.filename)).toEqual([
      script.filename,
      'VRForge_' + safeName(name) + '_AudioLinkBudget.md',
      'VRForge_' + safeName(name) + '_AudioLinkBudget.json',
    ])
    expect(JSON.parse(files[2].content)).toEqual({ input: report.input, report })
  })

  it('excludes Baked lights from the generated realtime shadow light count', () => {
    const script = generateAudioLinkAuditScript(evaluateAudioLinkBudget(makeInput()))
    expect(script.content).toMatch(
      /if \(light != null\s*&&\s*light\.shadows != LightShadows\.None\s*&&\s*light\.lightmapBakeType != LightmapBakeType\.Baked\)\s*shadowLightObjects\.Add\(light\.gameObject\);/,
    )
  })

  it('scopes the Quest PostProcessVolume warning to Quest targets', () => {
    const quest = generateAudioLinkAuditScript(evaluateAudioLinkBudget(makeInput({ target: 'quest' }))).content
    const pc = generateAudioLinkAuditScript(evaluateAudioLinkBudget(makeInput({ target: 'pc' }))).content
    expect(quest).toContain('TargetQuest = true;')
    expect(pc).toContain('TargetQuest = false;')
    expect(quest).toContain('if (TargetQuest && postProcessVolumeObjects.Count > 0)')
  })
})
