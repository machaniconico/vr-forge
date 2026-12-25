import { execFileSync } from 'node:child_process'
import { closeSync, openSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { XrScenarioPanel } from '../../features/studio/XrScenarioPanel'
import {
  createScenarioStep, generateReplayFiles, parseScenarioJson, sortScenarioSteps, validateScenario, XR_SCENARIO_PRESETS,
} from '../xrScenarioBuilder'

const [quest, pinch, avatar, stress] = XR_SCENARIO_PRESETS

describe('XR scenarios', () => {
  it.each(XR_SCENARIO_PRESETS)('validates and round-trips $name', scenario => {
    const validation = validateScenario(scenario)
    expect(validation).toMatchObject({ valid: true, errors: [], warnings: [], stats: {
      durationMs: scenario.durationMs, stepCount: scenario.steps.length,
      totalFrames: scenario.durationMs * scenario.targetHz / 1000,
    } })
    expect(parseScenarioJson(generateReplayFiles(scenario)[0].content)).toEqual({ ok: true, scenario, validation })
  })

  it('counts all tracks and keeps simultaneous events stable without mutating input', () => {
    expect(XR_SCENARIO_PRESETS).toHaveLength(4)
    expect(validateScenario(stress).stats.countsByKind).toEqual({
      'pose-6dof': 3, 'hand-gesture': 2, 'osc-event': 2, 'assert-budget': 2,
    })
    const [a, b, c] = stress.steps
    const steps = [c, b, a]
    expect(sortScenarioSteps(steps)).toEqual([a, c, b])
    expect(steps).toEqual([c, b, a])
    for (const s of stress.steps) {
      expect(validateScenario({ ...stress, steps: [createScenarioStep(s.kind, 'new', stress.durationMs)] }).valid).toBe(true)
    }
  })

  it('distinguishes budget warnings from errors', () => {
    const check = (maxGpuMs: number) => validateScenario({ ...quest, steps: [
      { ...quest.steps[2], payload: { maxGpuMs } },
    ] })
    expect(check(12).valid).toBe(true)
    expect(check(12).warnings).toHaveLength(1)
    expect(check(1000 / 90).warnings).toEqual([])
    for (const n of [0, -1, Infinity, NaN]) expect(check(n).valid).toBe(false)
  })

  it('rejects incorrect metadata, times, discriminants and payloads', () => {
    const pose = quest.steps[0], hand = pinch.steps[0], osc = avatar.steps[0]
    for (const patch of [
      { schemaVersion: 2 }, { name: ' ' }, { description: null }, { loop: 0 }, { targetHz: '90' },
      { targetHz: 60 }, { durationMs: 0 }, { durationMs: Infinity }, { steps: {} }, { steps: [null] },
      { steps: [pose, pose] }, { extra: true },
      ...[{ kind: 'missing' }, { id: '' }, { label: 3 }, { atMs: -1 }, { atMs: 5001 },
        { atMs: '0' }, { payload: null }, { payload: { ...pose.payload, x: '0' } },
      ].map(fields => ({ steps: [{ ...pose, ...fields }] })),
      ...[-1, 1.01, '1'].map(confidence => ({ steps: [{ ...hand, payload: { ...hand.payload, confidence } }] })),
      ...['foo', '/a b', '/a\n', '/a\0'].map(address => ({ steps: [{ ...osc, payload: { address, value: 1 } }] })),
    ]) {
      const bad = { ...quest, ...patch }
      expect(validateScenario(bad).valid).toBe(false)
      expect(parseScenarioJson(JSON.stringify(bad)).ok).toBe(false)
    }
    for (const text of ['{', 'null', '[]', 'NaN', 'Infinity', JSON.stringify(quest).replace('"x":0', '"x":1e999')]) {
      expect(parseScenarioJson(text)).toMatchObject({ ok: false, errors: expect.arrayContaining([expect.any(String)]) })
    }
  })

  it.each(['123 日本語 / ../ "$', '日本語', 'class'])('exports safe names for %s', name => {
    const files = generateReplayFiles({ ...quest, name })
    expect(files.map(f => f.language)).toEqual(['json', 'javascript', 'csharp'])
    const [json, node, unity] = files
    const stem = unity.filename.slice(0, -3)
    expect(stem).toMatch(/^[A-Za-z_][A-Za-z0-9_]*$/)
    expect(json.filename).toBe(stem + '.xr-scenario.json')
    expect(JSON.parse(json.content).name).toBe(name)
    expect(node.filename).toBe(stem + '_replay.mjs')
    expect(node.content).toContain('--send')
    expect(unity.filename).toBe(stem + '.cs')
    expect(unity.content).toContain('class ' + stem + ' : MonoBehaviour')
    expect(unity.content).toContain('FrameTimingManager.GetLatestTimings')
  })

  it('bounds the desktop ZIP stem and all replay filenames for long names', () => {
    const files = generateReplayFiles({ ...quest, name: 'a'.repeat(80) })
    const stem = files[0].filename.split('.')[0]
    expect(stem.length).toBeLessThanOrEqual(48)
    expect(files[2].filename).toBe(stem + '.cs')
    for (const file of files) expect(file.filename.length).toBeLessThanOrEqual(64)
  })

  it('warms up Unity frame timings before starting the clock for a budget check at 0 ms', () => {
    const [, , unity] = generateReplayFiles({ ...quest, steps: [
      { id: 'gpu', atMs: 0, label: 'GPU', kind: 'assert-budget', payload: { maxGpuMs: 1000 } },
    ] })
    const [startup, replay] = unity.content.split('double start = Time.realtimeSinceStartupAsDouble;')
    expect(startup).toMatch(/IEnumerator Start\(\).*frame < 5.*FrameTimingManager\.GetLatestTimings\(1, timings\) > 0\) break;\s+yield return null;/s)
    expect(replay).toContain('foreach (var step in steps)')
  })

  it('runs the exported Node module in dry-run mode in timestamp order', () => {
    const dir = mkdtempSync(join(tmpdir(), 'xr-scenario-'))
    try {
      const files = generateReplayFiles({ ...avatar, durationMs: 5,
        steps: [{ ...avatar.steps[1], atMs: 5 }, avatar.steps[0]] })
      for (const f of files) writeFileSync(join(dir, f.filename), f.content)
      const path = join(dir, 'run.log')
      const fd = openSync(path, 'w')
      try {
        execFileSync(process.execPath, [join(dir, files[1].filename)], { stdio: ['ignore', fd, 'inherit'], timeout: 3000 })
      } finally {
        closeSync(fd)
      }
      const log = readFileSync(path, 'utf8')
      expect(log).toMatch(/dry-run.*0 osc-event.*5 osc-event/s)
    } finally {
      rmSync(dir, { recursive: true })
    }
  })

  it('renders the editor, scrubber and export controls on the server', () => {
    const html = renderToStaticMarkup(createElement(XrScenarioPanel))
    for (const label of ['JSON インポート', 'XR 入力タイムライン', 'type="range"', 'Unity C#', 'ZIP 保存', '.xr-scenario.json'])
      expect(html).toContain(label)
  })
})
