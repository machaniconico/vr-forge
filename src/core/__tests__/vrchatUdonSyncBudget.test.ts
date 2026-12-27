import { describe, expect, it } from 'vitest'
import { quoteCSharp } from '../csharp'
import { safeName } from '../safeName'
import {
  buildUdonSyncBudgetMarkdown, createUdonSyncChannel, evaluateUdonSyncBudget,
  generateUdonSyncBudgetBundle, generateUdonSyncTemplateScript, normalizeUdonSyncBudgetInput,
  UDON_SYNC_PRESETS, UDON_SYNC_STATUS_LABELS, VRCHAT_UDON_CONTINUOUS_MAX_BYTES,
  VRCHAT_UDON_MANUAL_MAX_BYTES, VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC,
  type UdonFieldType, type UdonSyncBudgetInput, type UdonSyncChannel, type UdonSyncOptimizations,
} from '../vrchatUdonSyncBudget'

const noOpts: UdonSyncOptimizations = {
  convertContinuousToManual: false,
  throttleRateHz: 0,
  packBooleansToBitmask: false,
  quantizeFloatsToShort: false,
}

const makeChannel = (patch: Partial<UdonSyncChannel> = {}): UdonSyncChannel => ({
  id: 'ch', name: 'チャンネル', syncMode: 'manual', fieldType: 'int', count: 1,
  avgStringBytes: 0, updatesPerSec: 1, ownerScope: 'single-master', behaviorCount: 1,
  ...patch,
})

const makeInput = (
  patch: Partial<UdonSyncBudgetInput> = {},
  optPatch: Partial<UdonSyncOptimizations> = {},
): UdonSyncBudgetInput => ({
  worldName: 'TestWorld',
  playerCount: 16,
  channels: [makeChannel()],
  optimizations: { ...noOpts, ...optPatch },
  ...patch,
})

describe('VRChat Udon sync budget', () => {
  it('exports the official Udon networking constants', () => {
    expect(VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC).toBe(11000)
    expect(VRCHAT_UDON_CONTINUOUS_MAX_BYTES).toBe(200)
    expect(VRCHAT_UDON_MANUAL_MAX_BYTES).toBe(280496)
  })

  it('exposes the three presets with the expected names and status progression', () => {
    expect(UDON_SYNC_PRESETS.map(p => p.name)).toEqual([
      'カフェ・雑談ワールド（16 人・余裕）',
      '多人数ゲームワールド（40 人・要最適化）',
      '大型イベント会場（80 人・配信/演出）',
    ])
    const reports = UDON_SYNC_PRESETS.map(p => evaluateUdonSyncBudget(p))
    expect(reports[0].status).toBe('ok')
    expect(reports[0].after.peakSenderBytesPerSec).toBeLessThan(11000)
    expect(reports[1].before.peakSenderBytesPerSec).toBeGreaterThan(11000)
    expect(reports[1].before.status).toBe('over')
    expect(reports[1].after.peakSenderBytesPerSec).toBeLessThan(reports[1].before.peakSenderBytesPerSec)
    expect(reports[1].status).toBe('ok')
    expect(reports[2].before.status).toBe('over')
    expect(reports[2].after.peakSenderBytesPerSec).toBeLessThan(reports[2].before.peakSenderBytesPerSec)
    expect(reports[2].status).toBe('ok')
    for (const report of reports) {
      expect(report.errors).toEqual([])
      for (const value of [
        report.before.peakSenderBytesPerSec, report.before.instanceReceiveBytesPerSec,
        report.after.peakSenderBytesPerSec, report.after.instanceReceiveBytesPerSec,
        report.reductions.peakSender.amount, report.reductions.peakSender.percent,
        report.reductions.instanceReceive.amount, report.reductions.instanceReceive.percent,
      ]) expect(Number.isFinite(value)).toBe(true)
      for (const row of report.scalingTable) {
        expect([8, 16, 32, 40, 80]).toContain(row.playerCount)
        expect(Number.isFinite(row.peakSenderBytesPerSec)).toBe(true)
        expect(Number.isFinite(row.instanceReceiveBytesPerSec)).toBe(true)
      }
    }
  })

  it('adds a 12 byte packet header and calculates each field type payload', () => {
    const payload = (fieldType: UdonFieldType, count: number, avgStringBytes = 0,
      opts: Partial<UdonSyncOptimizations> = {}) => {
      const report = evaluateUdonSyncBudget(makeInput({
        channels: [makeChannel({ fieldType, count, avgStringBytes, behaviorCount: 1, updatesPerSec: 1 })],
        optimizations: { ...noOpts, ...opts },
      }))
      return { before: report.channels[0].beforeBytesPerPayload, after: report.channels[0].afterBytesPerPayload }
    }
    expect(payload('bool', 8).before).toBe(20)
    expect(payload('bool', 8, 0, { packBooleansToBitmask: true }).after).toBe(13)
    expect(payload('byte', 5).before).toBe(17)
    expect(payload('int', 5).before).toBe(32)
    expect(payload('float', 3).before).toBe(24)
    expect(payload('float', 3, 0, { quantizeFloatsToShort: true }).after).toBe(18)
    expect(payload('Vector3', 2).before).toBe(36)
    expect(payload('Vector3', 2, 0, { quantizeFloatsToShort: true }).after).toBe(24)
    expect(payload('Quaternion', 2).before).toBe(44)
    expect(payload('Quaternion', 2, 0, { quantizeFloatsToShort: true }).after).toBe(28)
    expect(payload('string', 2, 10).before).toBe(36)
    expect(payload('string', 2, 10, { packBooleansToBitmask: true }).after).toBe(36)
    expect(payload('string', 2, 10, { quantizeFloatsToShort: true }).after).toBe(36)
  })

  it('applies bitmask only to bool and quantization only to float, Vector3 and Quaternion', () => {
    const channels = [
      makeChannel({ id: 'bool', fieldType: 'bool', count: 8 }),
      makeChannel({ id: 'int', fieldType: 'int', count: 2 }),
      makeChannel({ id: 'string', fieldType: 'string', count: 2, avgStringBytes: 10 }),
      makeChannel({ id: 'vector', fieldType: 'Vector3', count: 2 }),
    ]
    const report = evaluateUdonSyncBudget(makeInput({
      channels, optimizations: { ...noOpts, packBooleansToBitmask: true, quantizeFloatsToShort: true },
    }))
    const byId = Object.fromEntries(report.channels.map(item => [item.id, item]))
    expect(byId.bool.beforeBytesPerPayload).toBe(20)
    expect(byId.bool.afterBytesPerPayload).toBe(13)
    expect(byId.int.beforeBytesPerPayload).toBe(byId.int.afterBytesPerPayload)
    expect(byId.string.beforeBytesPerPayload).toBe(byId.string.afterBytesPerPayload)
    expect(byId.vector.beforeBytesPerPayload).toBe(36)
    expect(byId.vector.afterBytesPerPayload).toBe(24)
    const onlyBitmask = evaluateUdonSyncBudget(makeInput({
      channels, optimizations: { ...noOpts, packBooleansToBitmask: true },
    }))
    expect(onlyBitmask.channels.find(item => item.id === 'vector')?.afterBytesPerPayload).toBe(36)
    expect(onlyBitmask.channels.find(item => item.id === 'int')?.afterBytesPerPayload).toBe(20)
  })

  it('flags Continuous payloads over 200 B and Manual payloads over 280,496 B', () => {
    const continuousOver = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ syncMode: 'continuous', fieldType: 'Vector3', count: 20, updatesPerSec: 1 })],
      optimizations: { ...noOpts },
    }))
    expect(continuousOver.before.continuousPayloadViolations).toHaveLength(1)
    expect(continuousOver.before.continuousPayloadViolations[0]).toMatchObject({
      bytesPerPayload: 252, limit: 200, excess: 52, syncMode: 'continuous',
    })
    expect(continuousOver.before.status).toBe('over')

    const converted = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ syncMode: 'continuous', fieldType: 'Vector3', count: 20, updatesPerSec: 1 })],
      optimizations: { ...noOpts, convertContinuousToManual: true },
    }))
    expect(converted.after.continuousPayloadViolations).toEqual([])
    expect(converted.after.manualPayloadViolations).toEqual([])
    expect(converted.after.status).toBe('ok')

    const exactContinuous = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ syncMode: 'continuous', fieldType: 'bool', count: 188, updatesPerSec: 1 })],
    }))
    expect(exactContinuous.before.continuousPayloadViolations).toEqual([])

    const manualOver = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({
        syncMode: 'manual', fieldType: 'string', count: 1000, avgStringBytes: 300, updatesPerSec: 0,
      })],
    }))
    expect(manualOver.before.manualPayloadViolations).toHaveLength(1)
    expect(manualOver.before.manualPayloadViolations[0]).toMatchObject({
      bytesPerPayload: 302012, limit: 280496, excess: 21516, syncMode: 'manual',
    })
    expect(manualOver.before.status).toBe('over')
  })

  it('calculates peak sender and instance receive for single-master and per-player channels', () => {
    const base = makeInput({
      playerCount: 40,
      channels: [
        makeChannel({ id: 'master', syncMode: 'manual', fieldType: 'int', count: 1, updatesPerSec: 5, ownerScope: 'single-master', behaviorCount: 1 }),
        makeChannel({ id: 'own', syncMode: 'manual', fieldType: 'bool', count: 1, updatesPerSec: 10, ownerScope: 'per-player', behaviorCount: 1 }),
      ],
    })
    const report = evaluateUdonSyncBudget(base)
    expect(report.before.peakSenderBytesPerSec).toBe(210)
    expect(report.before.instanceReceiveBytesPerSec).toBe(5150)
    expect(report.scalingTable.map(row => [row.playerCount, row.peakSenderBytesPerSec, row.instanceReceiveBytesPerSec])).toEqual([
      [8, 210, 990],
      [16, 210, 2030],
      [32, 210, 4110],
      [40, 210, 5150],
      [80, 210, 10350],
    ])
    expect(report.scalingTable.map(row => row.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'ok'])
  })

  it('grades warn at 85 percent and over above the 11,000 B/s limit', () => {
    const atWarn = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ fieldType: 'int', count: 10, updatesPerSec: 180, behaviorCount: 1 })],
    }))
    expect(atWarn.before.peakSenderBytesPerSec).toBe(9360)
    expect(atWarn.before.status).toBe('warn')
    const justUnderWarn = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ fieldType: 'int', count: 10, updatesPerSec: 179, behaviorCount: 1 })],
    }))
    expect(justUnderWarn.before.peakSenderBytesPerSec).toBe(9308)
    expect(justUnderWarn.before.status).toBe('ok')
    const over = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ fieldType: 'int', count: 10, updatesPerSec: 212, behaviorCount: 1 })],
    }))
    expect(over.before.peakSenderBytesPerSec).toBe(11024)
    expect(over.before.status).toBe('over')
  })

  it('grades the sender even when per-player fan-in pushes receive over 11,000 B/s', () => {
    const report = evaluateUdonSyncBudget(makeInput({
      playerCount: 40,
      channels: [makeChannel({ ownerScope: 'per-player', updatesPerSec: 20 })],
    }))
    for (const side of [report.before, report.after]) {
      expect(side).toMatchObject({ peakSenderBytesPerSec: 320, instanceReceiveBytesPerSec: 12480, status: 'ok' })
    }
    expect(report.status).toBe('ok')
    expect(report.scalingTable).toHaveLength(5)
    expect(report.scalingTable.find(row => row.playerCount === 40)).toMatchObject({
      peakSenderBytesPerSec: 320, instanceReceiveBytesPerSec: 12480, status: 'ok',
    })
    expect(report.scalingTable.every(row => row.status === 'ok')).toBe(true)
    expect(report.recommendations.join('\n')).not.toContain('送信帯域が 11,000 B/s を超えています')
  })

  it.each([
    { syncMode: 'continuous', fieldType: 'byte', count: 189, bytes: 201 },
    { syncMode: 'manual', fieldType: 'string', count: 1000, avgStringBytes: 300, bytes: 302012 },
  ] as const)('ignores oversized $syncMode payloads with zero Behaviours', ({ bytes, ...channel }) => {
    const report = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ ...channel, behaviorCount: 0 })],
    }))
    for (const side of [report.before, report.after]) {
      expect(side).toMatchObject({
        peakSenderBytesPerSec: 0, continuousPayloadViolations: [], manualPayloadViolations: [], status: 'ok',
      })
    }
    expect(report.status).toBe('ok')
    expect(report.channels[0]).toMatchObject({
      beforeBytesPerPayload: bytes, afterBytesPerPayload: bytes,
      beforePayloadStatus: 'ok', afterPayloadStatus: 'ok', excessBytes: 0,
    })
    expect(report.scalingTable.every(row => row.status === 'ok')).toBe(true)
  })

  it('reports payload violations in every scaling row without claiming a sender overage', () => {
    const report = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ syncMode: 'continuous', fieldType: 'byte', count: 189 })],
    }))
    expect(report.after.peakSenderBytesPerSec).toBe(201)
    expect(report.after.continuousPayloadViolations).toEqual([expect.objectContaining({ excess: 1 })])
    expect(report.status).toBe('over')
    expect(report.scalingTable.every(row => row.status === 'over')).toBe(true)
    const recommendations = report.recommendations.join('\n')
    expect(recommendations).toContain('ペイロード上限を超える')
    expect(recommendations).not.toContain('送信帯域が 11,000 B/s を超えています')
  })

  it.each([
    { hz: 220, bytes: 11000, exceeds: false },
    { hz: 221, bytes: 11050, exceeds: true },
  ])('reports a sender overage only above the limit ($bytes B/s)', ({ hz, bytes, exceeds }) => {
    const report = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ fieldType: 'byte', count: 38, updatesPerSec: hz })],
    }))
    expect(report.after.peakSenderBytesPerSec).toBe(bytes)
    expect(report.scalingTable.every(row => row.status === (exceeds ? 'over' : 'warn'))).toBe(true)
    expect(report.recommendations.join('\n').includes('送信帯域が 11,000 B/s を超えています')).toBe(exceeds)
  })

  it('clamps malformed, sparse, nullish, nonfinite and negative values without NaN', () => {
    const valid = makeChannel({ id: 'valid', fieldType: 'bool', count: 4, updatesPerSec: 2, behaviorCount: 1 })
    const raw = {
      worldName: 123,
      playerCount: -5,
      channels: [, null, undefined, {
        id: 5, name: 6, syncMode: 'bad', fieldType: 'bad', ownerScope: 'bad',
        count: NaN, avgStringBytes: -10, updatesPerSec: Infinity, behaviorCount: -2,
      }, valid],
      optimizations: {
        convertContinuousToManual: 'yes', throttleRateHz: NaN,
        packBooleansToBitmask: 1, quantizeFloatsToShort: null,
      },
    } as unknown as UdonSyncBudgetInput
    const report = evaluateUdonSyncBudget(raw)
    expect(report.input.worldName).toBe('')
    expect(report.input.playerCount).toBe(1)
    expect(report.errors.length).toBeGreaterThan(0)
    expect(report.input.optimizations).toEqual(noOpts)
    expect(report.input.channels).toHaveLength(4)
    expect(report.input.channels[3].id).toBe('valid')
    expect(report.input.channels.some(item => item.id === 'channel-2')).toBe(true)
    for (const item of report.input.channels) {
      expect(Number.isFinite(item.count)).toBe(true)
      expect(Number.isFinite(item.avgStringBytes)).toBe(true)
      expect(Number.isFinite(item.updatesPerSec)).toBe(true)
      expect(Number.isFinite(item.behaviorCount)).toBe(true)
      expect(item.count).toBeGreaterThanOrEqual(0)
      expect(item.updatesPerSec).toBeGreaterThanOrEqual(0)
      expect(item.behaviorCount).toBeGreaterThanOrEqual(0)
    }
    for (const value of [
      report.before.peakSenderBytesPerSec, report.before.instanceReceiveBytesPerSec,
      report.after.peakSenderBytesPerSec, report.after.instanceReceiveBytesPerSec,
      ...report.channels.flatMap(item => [
        item.beforeBytesPerPayload, item.afterBytesPerPayload,
        item.beforeSendBytesPerSec, item.afterSendBytesPerSec,
      ]),
    ]) expect(Number.isFinite(value)).toBe(true)
    expect(normalizeUdonSyncBudgetInput(null as unknown as UdonSyncBudgetInput)).toMatchObject({
      worldName: '', playerCount: 1, channels: [], optimizations: noOpts,
    })
  })

  it('recommends only optimizations that can affect the current channels', () => {
    const irrelevant = evaluateUdonSyncBudget(makeInput({
      channels: [makeChannel({ fieldType: 'int', count: 1, updatesPerSec: 1 })],
    }))
    const text = irrelevant.recommendations.join('\n')
    expect(text).not.toContain('ビットマスク')
    expect(text).not.toContain('量子化')
    expect(text).not.toContain('Manual 化')
    expect(text).not.toContain('更新頻度を 10 Hz')

    const relevant = evaluateUdonSyncBudget(makeInput({
      channels: [
        makeChannel({ id: 'bool', fieldType: 'bool', count: 8, updatesPerSec: 30 }),
        makeChannel({ id: 'float', fieldType: 'float', count: 2, updatesPerSec: 30 }),
        makeChannel({ id: 'continuous', syncMode: 'continuous', fieldType: 'int', count: 1, updatesPerSec: 30 }),
      ],
    }))
    const relevantText = relevant.recommendations.join('\n')
    expect(relevantText).toContain('ビットマスク')
    expect(relevantText).toContain('量子化')
    expect(relevantText).toContain('Manual 化')
    expect(relevantText).toContain('10 Hz')
    expect(createUdonSyncChannel('new', '追加')).toMatchObject({ syncMode: 'manual', fieldType: 'bool' })
  })

  it('builds Markdown with Before/After, scaling, channel breakdown and escaped names', () => {
    const input = makeInput({
      worldName: '12 / 雪 "world"\n|_*',
      playerCount: 40,
      channels: [makeChannel({ name: 'ホール|A_B', fieldType: 'string', count: 2, avgStringBytes: 80, updatesPerSec: 5 })],
    })
    const report = evaluateUdonSyncBudget(input)
    const markdown = buildUdonSyncBudgetMarkdown(report)
    for (const heading of ['## Before / After 比較', '## 人数スケーリング', '## チャンネル内訳', '## 改善提案']) {
      expect(markdown).toContain(heading)
    }
    expect(markdown).toContain('| 40 人 |')
    expect(markdown).toContain('| 80 人 |')
    expect(markdown).toContain('ホール\\|A\\_B')
    expect(markdown).toContain('- [ ]')
    expect(markdown).toContain('12 / 雪 "world"')
    expect(markdown).not.toContain('undefined')
    expect(markdown).not.toContain('NaN')
  })

  it('generates a Manual UdonSharp template with cooldown and safe literals', () => {
    const name = '12 / 雪 "world"\\\r\n\t\u0085\u2028\u2029'
    const report = evaluateUdonSyncBudget(makeInput({
      worldName: name,
      channels: [makeChannel({ syncMode: 'continuous', fieldType: 'Vector3', count: 2, updatesPerSec: 30 })],
    }))
    const script = generateUdonSyncTemplateScript(report)
    expect(script.filename).toBe('VRForge_' + safeName(name) + '_UdonSyncTemplate.cs')
    expect(script.language).toBe('csharp')
    expect(script.content).toContain('using UdonSharp;')
    expect(script.content).toContain('using VRC.SDKBase;')
    expect(script.content).toContain('[UdonBehaviourSyncMode(BehaviourSyncMode.Manual)]')
    expect(script.content).toContain(': UdonSharpBehaviour')
    expect(script.content).toContain('[UdonSynced]')
    expect(script.content).toContain('RequestSerialization();')
    expect(script.content).toContain('CooldownSeconds')
    expect(script.content).toContain('Time.time')
    expect(script.content).toContain('Networking.IsOwner')
    expect(script.content).toContain('private const string WorldName = ' + quoteCSharp(name) + ';')
    expect(script.content).toContain('PlayerLimitBytesPerSec = 11000f;')
    expect(script.content).not.toMatch(/NaN|Infinity/)
    expect(script.content).not.toMatch(/\d+f\d+f/)

    const files = generateUdonSyncBudgetBundle(report)
    expect(files.map(file => file.filename)).toEqual([
      script.filename,
      'VRForge_' + safeName(name) + '_UdonSyncBudget.md',
      'VRForge_' + safeName(name) + '_UdonSyncBudget.json',
    ])
    expect(JSON.parse(files[2].content)).toEqual({ input: report.input, report })
    expect(Object.keys(UDON_SYNC_STATUS_LABELS)).toEqual(['ok', 'warn', 'over'])
  })

  it.each([
    { label: 'explicit throttle', channels: [makeChannel({ updatesPerSec: 0.2 })], throttle: 2, seconds: '0.5f' },
    { label: 'explicit sub-Hz throttle', channels: [], throttle: 0.2, seconds: '5f' },
    {
      label: 'fastest active sub-Hz channel', throttle: 0, seconds: '5f',
      channels: [
        makeChannel({ updatesPerSec: 0.1 }), makeChannel({ updatesPerSec: 0.2 }),
        makeChannel({ updatesPerSec: 30, behaviorCount: 0 }), makeChannel({ updatesPerSec: 0 }),
      ],
    },
    {
      label: 'no active channels', throttle: 0, seconds: '1f',
      channels: [makeChannel({ updatesPerSec: 30, behaviorCount: 0 }), makeChannel({ updatesPerSec: 0 })],
    },
    {
      label: 'effective Manual conversion rate', throttle: 0, seconds: '0.25f',
      channels: [makeChannel({ syncMode: 'continuous', updatesPerSec: 30 })], convert: true,
    },
    { label: 'cooldown outside the float range', channels: [], throttle: Number.MIN_VALUE, seconds: 'float.MaxValue' },
  ])('generates the cooldown for $label', ({ channels, throttle, seconds, convert }) => {
    const report = evaluateUdonSyncBudget(makeInput({ channels }, {
      throttleRateHz: throttle, convertContinuousToManual: convert ?? false,
    }))
    expect(generateUdonSyncTemplateScript(report).content).toContain(`CooldownSeconds = ${seconds};`)
  })

  it('queues one delayed flush during cooldown and serializes the latest dirty value when it fires', () => {
    const script = generateUdonSyncTemplateScript(evaluateUdonSyncBudget(makeInput())).content
    const setter = script.match(/public void SetSyncedValue\(int value\)\s*\{([\s\S]*?)\n    \}/)?.[1]
    expect(setter).toMatch(/if \(!Networking\.IsOwner\(gameObject\)\) return;\s*syncedValue = value;\s*_dirty = true;/)
    expect(setter).toMatch(/if \(_flushScheduled\) return;\s*float remaining = nextRequestTime - Time\.time;/)
    expect(setter).toMatch(/if \(remaining > 0f\)\s*\{\s*_flushScheduled = true;\s*SendCustomEventDelayedSeconds\(nameof\(FlushPendingSync\), remaining\);\s*return;\s*\}\s*FlushPendingSync\(\);/)
    const flush = script.match(/public void FlushPendingSync\(\)\s*\{([\s\S]*?)\n    \}/)?.[1]
    expect(flush).toMatch(/_flushScheduled = false;\s*if \(!_dirty\) return;\s*_dirty = false;\s*if \(!Networking\.IsOwner\(gameObject\)\) return;\s*nextRequestTime = Time\.time \+ CooldownSeconds;\s*RequestSerialization\(\);/)
  })
})
