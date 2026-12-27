import { describe, expect, it } from 'vitest'
import { quoteCSharp } from '../csharp'
import { safeName } from '../safeName'
import {
  VRCHAT_AUDIO_BUDGETS, VRCHAT_AUDIO_PRESETS, VRCHAT_AUDIO_STATUS_LABELS,
  buildAttenuationCurve, buildVrchatAudioMarkdown, evaluateVrchatAudioBudget, generateVrchatAudioAuditScript,
  generateVrchatAudioBundle, generateVrchatPlayerVoiceScript, normalizeVrchatAudioInput,
  type VrchatAudioBudgetInput,
} from '../vrchatAudioBudget'

const preset = (id: string) => {
  const found = VRCHAT_AUDIO_PRESETS.find(item => item.id === id)
  if (!found) throw new Error('missing preset ' + id)
  return found
}

const makeInput = (patch: Partial<VrchatAudioBudgetInput> = {}): VrchatAudioBudgetInput => {
  const base = preset('cafe-chat')
  const { voice, sources, optimize, ...rest } = patch
  return {
    ...base,
    ...rest,
    voice: { ...base.voice, ...voice },
    sources: { ...base.sources, ...sources },
    optimize: { ...base.optimize, ...optimize },
  }
}

describe('VRChat audio and voice budget', () => {
  it('exports four presets and evaluates finite Before/After metrics for each', () => {
    expect(VRCHAT_AUDIO_PRESETS.map(p => p.id)).toEqual([
      'cafe-chat', 'club-live', 'quest-lite', 'dense-pcm',
    ])
    const reports = VRCHAT_AUDIO_PRESETS.map(p => evaluateVrchatAudioBudget(p))
    expect(reports.map(r => r.status)).toEqual(['ok', 'ok', 'ok', 'ok'])
    expect(reports[3].before.pcStatus).toBe('over')
    expect(reports[3].after.pcStatus).toBe('ok')
    const curvePointCounts = [23, 23, 21, 23]
    for (const [index, report] of reports.entries()) {
      expect(report.errors).toEqual([])
      expect(report.attenuationCurve).toHaveLength(curvePointCounts[index])
      for (const value of [
        report.before.bgmRamMb, report.before.sfxRamMb, report.before.totalRamMb,
        report.before.pcCpuMs, report.before.questCpuMs,
        report.after.bgmRamMb, report.after.sfxRamMb, report.after.totalRamMb,
        report.after.pcCpuMs, report.after.questCpuMs,
        report.reductions.ramMb.before, report.reductions.ramMb.after,
        report.reductions.ramMb.saved, report.reductions.ramMb.percent,
        report.reductions.questCpuMs.saved, report.reductions.questCpuMs.percent,
        report.reductions.pcCpuMs.saved, report.reductions.pcCpuMs.percent,
        ...report.breakdown.flatMap(row => [row.before, row.after]),
        ...report.attenuationCurve.flatMap(point => [point.distanceM, point.gainLinear, point.gainDb]),
      ]) expect(Number.isFinite(value)).toBe(true)
      expect(report.recommendations.length).toBeGreaterThan(0)
      expect(report.warnings.length).toBeGreaterThanOrEqual(0)
    }
    const cafe = reports[0]
    expect(cafe.before.bgmRamMb).toBe(0.5)
    expect(reports[2].input.sources.forceToMono).toBe(true)
    expect(reports[2].input.sources.spatialSourceCount).toBe(4)
    expect(reports[2].after.questStatus).toBe('ok')
  })

  it('uses the PC and Quest caps independently when targeting both platforms', () => {
    const base = makeInput()
    const input = {
      ...base,
      sources: { ...base.sources, spatialSourceCount: 12, avatarAudioSources: 1 },
      voice: { ...base.voice, activeSpeakers: 8 },
      optimize: { ...base.optimize, capSpatialSources: true },
    }
    const both = evaluateVrchatAudioBudget({ ...input, target: 'both' })
    const pc = evaluateVrchatAudioBudget({ ...input, target: 'pc' })
    const quest = evaluateVrchatAudioBudget({ ...input, target: 'quest' })
    expect(both.before).toMatchObject({ pcConcurrentVoices: 20, questConcurrentVoices: 20 })
    expect(both.after).toMatchObject({ pcConcurrentVoices: 14, questConcurrentVoices: 12, concurrentVoices: 14 })
    expect(pc.after.concurrentVoices).toBe(14)
    expect(quest.after.concurrentVoices).toBe(12)
    const markdown = buildVrchatAudioMarkdown(both)
    expect(markdown).toContain('| PC 同時ボイス数 | 20 本 | 14 本 | -6 本 | -30% |')
    expect(markdown).toContain('| Quest 同時ボイス数 | 20 本 | 12 本 | -8 本 | -40% |')
    expect(both.before.questStatus).toBe('over')
    expect(both.after.pcCpuMs).toBe(pc.after.pcCpuMs)
    expect(both.after.pcCpuMs).toBe(1.1)
    expect(both.after.questCpuMs).toBe(quest.after.questCpuMs)
    expect(both.after.questCpuMs).toBe(1.98)
    expect(both.after.questStatus).toBe('warn')
    expect(both.status).toBe('warn')
    expect(both.reductions.questCpuMs).toEqual(quest.reductions.questCpuMs)
    expect(both.breakdown.find(row => row.key === 'questCpu')?.after).toBe(1.98)
    expect(both.recommendations.join('\n')).not.toContain('Quest ビルドでは空間音源を 4 本以下')
  })

  it('documents PC and Quest limits and reduces RAM and CPU on the dense preset', () => {
    expect(VRCHAT_AUDIO_BUDGETS.pc.ramMb).toEqual({ limit: 96, warn: 72 })
    expect(VRCHAT_AUDIO_BUDGETS.quest.cpuMs).toEqual({ limit: 2, warn: 1.4 })
    expect(Object.keys(VRCHAT_AUDIO_STATUS_LABELS)).toEqual(['ok', 'warn', 'over'])

    const dense = evaluateVrchatAudioBudget(preset('dense-pcm'))
    expect(dense.before.pcStatus).toBe('over')
    expect(dense.before.totalRamMb).toBeGreaterThan(110)
    expect(dense.after.totalRamMb).toBeLessThan(10)
    expect(dense.reductions.ramMb.saved).toBeGreaterThan(100)
    expect(dense.reductions.ramMb.percent).toBeGreaterThan(90)
    expect(dense.reductions.pcCpuMs.saved).toBeGreaterThan(0)
    expect(dense.reductions.questCpuMs.saved).toBeGreaterThan(dense.reductions.pcCpuMs.saved)
    expect(dense.reductions.ramMb.saved).toBeCloseTo(
      dense.reductions.ramMb.before - dense.reductions.ramMb.after, 2,
    )
    expect(dense.warnings.join('\n')).toContain('DecompressOnLoad')
    expect(dense.warnings.join('\n')).toContain('PCM')
    expect(dense.recommendations.length).toBeGreaterThan(0)

    const club = evaluateVrchatAudioBudget(preset('club-live'))
    expect(club.before.bgmRamMb).toBeGreaterThan(club.after.bgmRamMb)
    expect(club.after.bgmRamMb).toBe(0.5)
    expect(club.before.questCpuMs).toBeGreaterThan(club.after.questCpuMs)
  })

  it('applies each optimization lever only when enabled', () => {
    const base = makeInput({ target: 'both' })
    const noOptimize: VrchatAudioBudgetInput = {
      ...base,
      sources: {
        ...base.sources,
        spatialSourceCount: 12,
        bgmClipMinutes: 8,
        compression: 'ADPCM',
        loadType: 'CompressedInMemory',
        forceToMono: false,
        vorbisQuality: 90,
      },
      optimize: {
        forceStreamingBgm: false,
        forceMonoSfx: false,
        capSpatialSources: false,
        useVorbisQuality70: false,
      },
    }
    const off = evaluateVrchatAudioBudget(noOptimize)
    expect(off.after.totalRamMb).toBe(off.before.totalRamMb)
    expect(off.after.pcCpuMs).toBe(off.before.pcCpuMs)
    expect(off.after.questCpuMs).toBe(off.before.questCpuMs)
    expect(off.after.settings.compression).toBe('ADPCM')
    expect(off.after.settings.spatialSourceCount).toBe(12)

    const streaming = evaluateVrchatAudioBudget({
      ...noOptimize, optimize: { ...noOptimize.optimize, forceStreamingBgm: true },
    })
    expect(streaming.after.bgmRamMb).toBe(0.5)
    expect(streaming.after.sfxRamMb).toBe(off.after.sfxRamMb)

    const mono = evaluateVrchatAudioBudget({
      ...noOptimize, optimize: { ...noOptimize.optimize, forceMonoSfx: true },
    })
    expect(mono.after.sfxRamMb).toBeLessThan(off.after.sfxRamMb)

    const capped = evaluateVrchatAudioBudget({
      ...noOptimize, optimize: { ...noOptimize.optimize, capSpatialSources: true },
    })
    expect(capped.after.settings.spatialSourceCount).toBe(6)
    expect(capped.after.pcCpuMs).toBeLessThan(off.after.pcCpuMs)
    const questCap = evaluateVrchatAudioBudget({
      ...noOptimize,
      target: 'quest',
      optimize: { ...noOptimize.optimize, capSpatialSources: true },
    })
    expect(questCap.after.settings.spatialSourceCount).toBe(4)

    const vorbis = evaluateVrchatAudioBudget({
      ...noOptimize, optimize: { ...noOptimize.optimize, useVorbisQuality70: true },
    })
    expect(vorbis.after.settings.compression).toBe('Vorbis')
    expect(vorbis.after.settings.vorbisQuality).toBe(70)
    expect(vorbis.after.sfxRamMb).toBeLessThan(off.after.sfxRamMb)
  })

  it('builds a monotonic attenuation curve with exact near and far boundaries', () => {
    const report = evaluateVrchatAudioBudget(makeInput({
      voice: { ...makeInput().voice, nearMeters: 2, farMeters: 10 },
    }))
    const curve = report.attenuationCurve
    expect(curve).toHaveLength(21)
    expect(curve[0].distanceM).toBe(0)
    expect(curve[curve.length - 1].distanceM).toBe(40)
    expect(curve[0].gainLinear).toBe(1)
    expect(curve[0].gainDb).toBe(0)
    const nearPoint = curve.find(point => point.distanceM === 2)
    const farPoint = curve.find(point => point.distanceM === 10)
    expect(nearPoint?.gainLinear).toBe(1)
    expect(farPoint?.gainLinear).toBe(0)
    expect(farPoint?.gainDb).toBe(-120)
    for (const point of curve) {
      if (point.distanceM > 10) {
        expect(point.gainLinear).toBe(0)
        expect(point.gainDb).toBe(-120)
      }
      if (point.distanceM > 2 && point.distanceM < 10) {
        expect(point.gainLinear).toBeGreaterThan(0)
        expect(point.gainLinear).toBeLessThan(1)
        expect(point.gainDb).toBeLessThan(0)
      }
    }
    for (let i = 1; i < curve.length; i += 1) {
      expect(curve[i].gainLinear).toBeLessThanOrEqual(curve[i - 1].gainLinear)
      expect(curve[i].gainDb).toBeLessThanOrEqual(curve[i - 1].gainDb)
    }

    const longFar = evaluateVrchatAudioBudget(makeInput({
      voice: { ...makeInput().voice, nearMeters: 0, farMeters: 70 },
    }))
    expect(longFar.attenuationCurve[longFar.attenuationCurve.length - 1].distanceM).toBe(70)
  })

  it.each([
    [0, 5],
    [-5, 5],
    [NaN, 21],
    [Infinity, 21],
    [2.6, 7],
    [201, 201],
  ])('builds a finite attenuation curve with %s segments', (segments, pointCount) => {
    const curve = buildAttenuationCurve(2, 10, segments)

    expect(curve).toHaveLength(pointCount)
    expect(curve.every(point => [point.distanceM, point.gainLinear, point.gainDb].every(Number.isFinite))).toBe(true)
    expect(curve.find(point => point.distanceM === 2)?.gainLinear).toBe(1)
    expect(curve.find(point => point.distanceM === 10)?.gainLinear).toBe(0)
    expect(curve[curve.length - 1].distanceM).toBe(40)
  })

  it('normalizes malformed, nullish, nonfinite, non-string and inverted values without throwing', () => {
    const broken = {
      worldName: 123,
      target: 'mobile',
      voice: {
        gainDb: NaN,
        nearMeters: 20,
        farMeters: 5,
        volumetricRadius: Infinity,
        lowpass: 'yes',
        playerCount: -3,
        activeSpeakers: 99,
      },
      sources: {
        spatialSourceCount: NaN,
        avatarAudioSources: 'many',
        bgmClipMinutes: Infinity,
        sfxClipCount: -10,
        sampleRateHz: 96000,
        compression: 'MP3',
        loadType: 'Memory',
        forceToMono: 1,
        vorbisQuality: 999,
      },
      optimize: {
        forceStreamingBgm: 'yes',
        forceMonoSfx: 1,
        capSpatialSources: null,
        useVorbisQuality70: 0,
      },
    }
    const report = evaluateVrchatAudioBudget(broken as unknown as VrchatAudioBudgetInput)
    expect(report.errors.length).toBeGreaterThan(0)
    expect(report.input.worldName).toBe('')
    expect(report.input.target).toBe('pc')
    expect(report.input.voice.farMeters).toBeGreaterThanOrEqual(report.input.voice.nearMeters + 0.5)
    expect(report.input.voice.playerCount).toBe(1)
    expect(report.input.voice.activeSpeakers).toBe(1)
    expect(report.input.sources.sampleRateHz).toBe(44100)
    expect(report.input.sources.compression).toBe('Vorbis')
    expect(report.input.sources.loadType).toBe('Streaming')
    expect(report.input.sources.vorbisQuality).toBe(100)
    expect(report.input.optimize).toEqual({
      forceStreamingBgm: false, forceMonoSfx: false, capSpatialSources: false, useVorbisQuality70: false,
    })
    for (const value of [
      report.before.totalRamMb, report.after.totalRamMb,
      report.before.pcCpuMs, report.after.questCpuMs,
      report.reductions.ramMb.saved, report.reductions.questCpuMs.percent,
      ...report.attenuationCurve.flatMap(point => [point.distanceM, point.gainLinear, point.gainDb]),
    ]) expect(Number.isFinite(value)).toBe(true)

    for (const raw of [null, undefined, 0, 'world', [], { worldName: { toString: () => 'x' } }]) {
      const normalized = normalizeVrchatAudioInput(raw)
      expect(typeof normalized.worldName).toBe('string')
      expect(normalized.voice.farMeters).toBeGreaterThanOrEqual(normalized.voice.nearMeters + 0.5)
      expect(normalized.voice.activeSpeakers).toBeLessThanOrEqual(normalized.voice.playerCount)
      expect(Number.isFinite(normalized.voice.gainDb)).toBe(true)
      expect(Number.isFinite(normalized.sources.vorbisQuality)).toBe(true)
    }
    expect(normalizeVrchatAudioInput(null)).toMatchObject({ worldName: '', target: 'pc' })
    const clamped = normalizeVrchatAudioInput(makeInput({
      voice: { ...makeInput().voice, activeSpeakers: 999, playerCount: 10, farMeters: 0, nearMeters: 5 },
      sources: { ...makeInput().sources, spatialSourceCount: 999, sfxClipCount: 999, bgmClipMinutes: -5 },
    }))
    expect(clamped.voice.activeSpeakers).toBe(10)
    expect(clamped.voice.farMeters).toBe(5.5)
    expect(clamped.sources.spatialSourceCount).toBe(64)
    expect(clamped.sources.sfxClipCount).toBe(200)
    expect(clamped.sources.bgmClipMinutes).toBe(0)
  })

  it.each([
    [1, 1.5, 1.25],
    [1.001, 1.505, 1.253],
    [40, 40.5, 40.25],
  ])('keeps exact attenuation boundaries and midpoint for Near %s / Far %s', (nearMeters, farMeters, midpoint) => {
    const base = makeInput()
    const { attenuationCurve: curve } = evaluateVrchatAudioBudget({
      ...base, voice: { ...base.voice, nearMeters, farMeters },
    })
    const distances = curve.map(point => point.distanceM)
    const maxDistance = Math.max(40, Math.ceil(farMeters))
    expect(distances).toEqual([...new Set(distances)].sort((a, b) => a - b))
    expect(distances).toEqual(expect.arrayContaining(
      Array.from({ length: 21 }, (_, index) => maxDistance * index / 20),
    ))
    expect(curve.find(point => point.distanceM === nearMeters)?.gainLinear).toBe(1)
    expect(curve.find(point => point.distanceM === farMeters)).toMatchObject({ gainLinear: 0, gainDb: -120 })
    const middle = curve.find(point => point.distanceM === midpoint)
    expect(middle?.gainLinear).toBeGreaterThan(0)
    expect(middle?.gainLinear).toBeLessThan(1)
  })

  it.each([
    [0, 0, 50, 0.5, 0.4],
    [1, 1.5, 1.5, 1.5, 1.4],
    [1, 1.506, 50, 1.506, 1.41],
    [1, 1.5, 0.75, 1.5, 0.75],
  ])('keeps the normalized and exported voice radius below Far for %s / %s / %s',
    (nearMeters, farMeters, volumetricRadius, expectedFar, expectedRadius) => {
      const base = makeInput()
      const input = { ...base, voice: { ...base.voice, nearMeters, farMeters, volumetricRadius } }
      const { voice } = normalizeVrchatAudioInput(input)
      expect(voice.farMeters).toBe(expectedFar)
      expect(voice.volumetricRadius).toBe(expectedRadius)
      expect(voice.volumetricRadius).toBeLessThan(voice.farMeters)

      const script = generateVrchatPlayerVoiceScript(evaluateVrchatAudioBudget(input)).content
      const exportedFar = Number(script.match(/VoiceDistanceFar = ([^;]+)f;/)?.[1])
      const exportedRadius = Number(script.match(/VoiceVolumetricRadius = ([^;]+)f;/)?.[1])
      expect(exportedFar).toBeCloseTo(expectedFar)
      expect(exportedRadius).toBeCloseTo(expectedRadius)
      expect(Math.fround(exportedRadius)).toBeLessThan(Math.fround(exportedFar))
    },
  )

  it.each([
    [0, false, '0f'],
    [65.5, false, '0.655f'],
    [80, true, '0.7f'],
    [100, false, '1f'],
  ])('exports Vorbis quality %s on Unity’s 0–1 scale', (vorbisQuality, useVorbisQuality70, literal) => {
    const base = makeInput()
    const report = evaluateVrchatAudioBudget({
      ...base,
      sources: { ...base.sources, vorbisQuality },
      optimize: { ...base.optimize, useVorbisQuality70 },
    })
    const { content } = generateVrchatAudioAuditScript(report)
    expect(content).toContain('private const float RecommendedQuality = ' + literal + ';')
    expect(content).toMatch(/settings\.compressionFormat == AudioCompressionFormat\.Vorbis &&\s+settings\.quality > RecommendedQuality;/)
  })

  it.each([
    ['pc', false, true],
    ['quest', true, false],
    ['both', true, true],
  ] as const)('audits effective Android sample settings for target %s', (target, auditQuest, auditPc) => {
    const report = evaluateVrchatAudioBudget(makeInput({ target }))
    const { content } = generateVrchatAudioAuditScript(report)
    expect(content).toContain('private static readonly bool AuditQuest = ' + auditQuest + ';')
    expect(content).toContain('private static readonly bool AuditPc = ' + auditPc + ';')
    expect(content).toContain('AuditQuest && importer.ContainsSampleSettingsOverride("Android")')
    expect(content).toContain('AudioImporterSampleSettings settings = importer.defaultSampleSettings;')
    expect(content).toContain('hasAndroidOverride ? importer.GetOverrideSampleSettings("Android") : settings')
    expect(content).toContain(`var needsFix = false;
            if (AuditPc) needsFix |= AuditSettings(path, importer, effectivePcSettings, isBgm, false);
            if (AuditQuest) needsFix |= AuditSettings(path, importer, effectiveSettings, isBgm, true);
            if (needsFix) needsChanges++;`)
    expect(content).toContain('var recommendedCompression = isQuest ? AudioCompressionFormat.Vorbis : RecommendedCompression;')
    expect(content.match(/needsChanges\+\+/g)).toHaveLength(1)
    expect(content).toMatch(/var needsFix = !loadTypeOk \|\| settings\.compressionFormat != recommendedCompression \|\|\s+qualityTooHigh/)
    expect(content).toContain('if (needsFix) needsChanges++;')
  })

  it.each(['pc', 'both'] as const)('audits effective Standalone sample settings in the %s bundle', target => {
    const report = evaluateVrchatAudioBudget(makeInput({ target }))
    const audit = generateVrchatAudioBundle(report).find(
      file => file.filename === 'Editor/VRForgeAudioAudit_' + safeName(report.input.worldName) + '.cs',
    )

    expect(audit?.content).toContain('AuditPc && importer.ContainsSampleSettingsOverride("Standalone")')
    expect(audit?.content).toContain('var effectivePcSettings = hasStandaloneOverride ? importer.GetOverrideSampleSettings("Standalone") : settings;')
  })

  it.each([
    ['pc', [['96', 'PC']]],
    ['quest', [['24', 'Quest']]],
    ['both', [['96', 'PC'], ['24', 'Quest']]],
  ] as const)('emits only the relevant RAM warnings for %s', (target, expected) => {
    const { content } = generateVrchatAudioAuditScript(evaluateVrchatAudioBudget(makeInput({ target })))
    const checks = content.matchAll(/if \(EstimatedRamMb > (\d+)f\)\s+Debug\.LogWarning\("\[VRForge\] 推定音声 RAM が (PC|Quest) 予算/g)
    expect(Array.from(checks, match => match.slice(1))).toEqual(expected)
    expect(content.match(/EstimatedRamMb >/g)).toHaveLength(expected.length)
  })

  it('shows an increase and unchanged values without double or negative zero signs', () => {
    const base = makeInput()
    const report = evaluateVrchatAudioBudget({
      ...base,
      sources: { ...base.sources, loadType: 'CompressedInMemory', bgmClipMinutes: 0.46, sfxClipCount: 0 },
    })
    const markdown = buildVrchatAudioMarkdown(report)
    expect(markdown).toContain('| BGM RAM | 0.45 MB | 0.5 MB | +0.05 MB | +11.11% |')
    expect(markdown).toContain('| SFX RAM | 0 MB | 0 MB | 0 MB | 0% |')
    expect(markdown).not.toMatch(/--\d/)
  })

  it('generates separate checks for the club preset’s stereo BGM and mono SFX', () => {
    const report = evaluateVrchatAudioBudget(preset('club-live'))
    expect(report.after.settings).toMatchObject({
      bgmLoadType: 'Streaming', bgmForceToMono: false,
      sfxLoadType: 'CompressedInMemory', sfxForceToMono: true,
    })
    const { content } = generateVrchatAudioAuditScript(report)
    expect(content).toContain('AssetDatabase.LoadAssetAtPath<AudioClip>(path)')
    expect(content).toContain('var isBgm = clip.length >= 30f;')
    expect(content).toMatch(/var loadTypeOk = isBgm\s+\? settings\.loadType == AudioClipLoadType\.Streaming\s+: settings\.loadType == AudioClipLoadType\.CompressedInMemory \|\|\s+settings\.loadType == AudioClipLoadType\.DecompressOnLoad;/)
    expect(content).toContain('(!isBgm && !importer.forceToMono)')
  })

  it('builds Markdown with summary, comparison, warnings and escaped world names', () => {
    const input = makeInput({
      worldName: '12 / 雪 "world"\n|_*',
      target: 'quest',
      sources: {
        ...makeInput().sources,
        compression: 'PCM', loadType: 'DecompressOnLoad', sampleRateHz: 48000,
        spatialSourceCount: 12, bgmClipMinutes: 6,
      },
      optimize: {
        forceStreamingBgm: false, forceMonoSfx: false, capSpatialSources: false, useVorbisQuality70: false,
      },
    })
    const report = evaluateVrchatAudioBudget(input)
    const markdown = buildVrchatAudioMarkdown(report)
    for (const heading of [
      '## 設定サマリー', '## Before / After 比較', '## 判定', '## 距離減衰', '## 警告', '## 改善アクション',
    ]) expect(markdown).toContain(heading)
    expect(markdown).toContain('| 指標 | Before | After | 削減量 | 削減率 |')
    expect(markdown).toContain('12 / 雪 "world"')
    expect(markdown).toContain('- [ ]')
    expect(markdown).not.toContain('undefined')
    expect(markdown).not.toContain('NaN')

    const errorsMarkdown = buildVrchatAudioMarkdown(evaluateVrchatAudioBudget({
      ...input, sources: { ...input.sources, vorbisQuality: NaN },
    }))
    expect(errorsMarkdown).toContain('## 入力補正')
  })

  it('generates guarded Unity Editor audit, UdonSharp voice and Markdown files with escaping', () => {
    const name = '12 / 雪 "world"\\\r\n\t\u0085\u2028\u2029x'
    const input = makeInput({
      worldName: name,
      target: 'both',
      voice: { ...makeInput().voice, gainDb: 15, nearMeters: 1.5, farMeters: 12, volumetricRadius: 2.5, lowpass: true },
    })
    const report = evaluateVrchatAudioBudget(input)
    const safe = safeName(name)

    const audit = generateVrchatAudioAuditScript(report)
    expect(audit.filename).toBe('Editor/VRForgeAudioAudit_' + safe + '.cs')
    expect(audit.language).toBe('csharp')
    expect(audit.content).toMatch(/^#if UNITY_EDITOR[\s\S]*#endif/)
    expect(audit.content).toMatch(new RegExp('public static class VRForgeAudioAudit_' + safe))
    expect(audit.content).toContain('private const string WorldName = ' + quoteCSharp(name) + ';')
    expect(audit.content).toContain('AssetDatabase.FindAssets("t:AudioClip")')
    expect(audit.content).toContain('AssetDatabase.GUIDToAssetPath(guid)')
    expect(audit.content).toContain('AssetImporter.GetAtPath(path) as AudioImporter')
    expect(audit.content).toContain('importer.defaultSampleSettings')
    expect(audit.content).toContain('importer.GetOverrideSampleSettings("Android")')
    expect(audit.content).toContain('settings.loadType')
    expect(audit.content).toContain('settings.compressionFormat')
    expect(audit.content).toContain('settings.quality')
    expect(audit.content).toContain('importer.forceToMono')
    expect(audit.content).toContain('Debug.Log(')
    expect(audit.content).toContain('Debug.LogWarning(')
    expect(audit.content).not.toMatch(/NaN|Infinity/)

    const voice = generateVrchatPlayerVoiceScript(report)
    expect(voice.filename).toBe('VRForgePlayerVoice_' + safe + '.cs')
    expect(voice.language).toBe('csharp')
    expect(voice.content).toMatch(/^#if UDONSHARP[\s\S]*#endif/)
    expect(voice.content).toContain('public class VRForgePlayerVoice_' + safe + ' : UdonSharpBehaviour')
    expect(voice.content).toContain('public override void OnPlayerJoined(VRCPlayerApi player)')
    expect(voice.content).toContain('player.SetVoiceGain(VoiceGain);')
    expect(voice.content).toContain('player.SetVoiceDistanceNear(VoiceDistanceNear);')
    expect(voice.content).toContain('player.SetVoiceDistanceFar(VoiceDistanceFar);')
    expect(voice.content).toContain('player.SetVoiceVolumetricRadius(VoiceVolumetricRadius);')
    expect(voice.content).toContain('player.SetVoiceLowpass(VoiceLowpass);')
    expect(voice.content).toContain('VoiceGain = 15f;')
    expect(voice.content).toContain('VoiceDistanceNear = 1.5f;')
    expect(voice.content).toContain('VoiceDistanceFar = 12f;')
    expect(voice.content).toContain('VoiceVolumetricRadius = 2.5f;')
    expect(voice.content).toContain('VoiceLowpass = true;')
    expect(voice.content).not.toMatch(/NaN|Infinity/)

    const files = generateVrchatAudioBundle(report)
    expect(files.map(file => file.filename)).toEqual([
      audit.filename,
      voice.filename,
      'VRForgeAudioReport_' + safe + '.md',
    ])
    expect(files[2].content).toContain('## Before / After 比較')
    expect(files[2].content).toContain('- [ ]')
  })
})
