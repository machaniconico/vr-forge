import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { expect, it } from 'vitest'
import {
  generateXrCiBundle, XR_CI_PRESETS, xrRegressionDefaults, xrRegressionLimits, type XrCiInput,
} from '../xrCiGenerator'

const quest = XR_CI_PRESETS[0].input
const paths = ['.github/workflows/xr-preflight-ci.yml', 'scripts/check_xr_budget.py', 'xr-budget.config.json']

it.each(XR_CI_PRESETS)('generates a matching workflow and config for $label', ({ input }) => {
  const files = generateXrCiBundle(input)
  expect(files.map(file => file.filename)).toEqual(paths)
  expect(JSON.parse(files[2].content)).toEqual(input)
  const yaml = files[0].content
  expect(yaml).toContain('on: [pull_request, push]')
  expect(yaml).toContain('python3 scripts/check_xr_budget.py --config xr-budget.config.json --metrics artifacts/metrics.json')
  expect(yaml.includes('--apk artifacts/app.apk')).toBe(input.target === 'quest')
})

it('omits the APK argument for WebXR on Quest', () => {
  const [workflow] = generateXrCiBundle({ ...quest, engine: 'webxr' })
  expect(workflow.content).not.toContain('--apk')
})

it('uses the package manager declared by the WebXR project', () => {
  const [workflow] = generateXrCiBundle({ ...quest, engine: 'webxr' })
  expect(workflow.content).toContain('pnpm/action-setup@v4')
  expect(workflow.content).not.toContain('version: 10')
})

it.each([
  ['unity', 'Unity -batchmode'], ['godot', 'godot --headless'],
  ['unreal', 'Automation RunTests'], ['webxr', 'pnpm test && pnpm build'],
] as const)('toggles %s headless execution', (engine, command) => {
  const input = { ...quest, engine }
  expect(generateXrCiBundle(input)[0].content).toContain(command)
  const [workflow, , config] = generateXrCiBundle({ ...input, runHeadlessTests: false })
  expect(workflow.content).not.toContain(command)
  expect(workflow.content).toContain('XR budget gate')
  expect(JSON.parse(config.content).runHeadlessTests).toBe(false)
})

it('keeps project names out of executable syntax and normalizes invalid values', () => {
  const files = generateXrCiBundle({
    ...quest, projectName: 'XR\nrun: $(touch injected)', engine: 'unreal',
    maxGpuMs: NaN, maxApkMb: Infinity, maxVramMb: -Infinity,
    targetHz: 91, target: 'constructor',
  } as unknown as XrCiInput)
  for (const file of files) expect(file.content).not.toMatch(/\$\(|\nrun:|NaN|Infinity/)
  expect(JSON.parse(files[2].content)).toEqual({ ...quest, engine: 'unreal', projectName: 'XR_run_touch_injected' })
  expect(files[0].content).toContain('XR_run_touch_injected.uproject')
  for (const [value, gpu, apk, vram] of [[-1, 2, 50, 128], [9999, 20, 4000, 4096]]) {
    const config = generateXrCiBundle({
      ...quest, engine: '__proto__' as XrCiInput['engine'], maxGpuMs: value, maxApkMb: value, maxVramMb: value,
    })[2]
    expect(JSON.parse(config.content)).toMatchObject({ engine: 'unity', maxGpuMs: gpu, maxApkMb: apk, maxVramMb: vram })
  }
})

it('compiles and enforces the generated Python gates independently and together', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'xr-ci-'))
  const write = (name: string, data: string | Uint8Array) => writeFileSync(join(cwd, name), data)
  function python(status: number, ...args: string[]) {
    const result = spawnSync('python3', args, { cwd, encoding: 'utf8' })
    expect(result.status, result.error?.message ?? result.stderr).toBe(status)
    expect(result.stderr).not.toContain('Traceback')
    return result.stderr
  }
  try {
    mkdirSync(join(cwd, 'scripts'))
    const [, script, config] = generateXrCiBundle(quest)
    write(script.filename, script.content)
    write(config.filename, config.content)
    python(0, '-m', 'py_compile', script.filename)
    const metrics = { gpuMs: quest.maxGpuMs, vramMb: quest.maxVramMb, fps: quest.targetHz }
    const args = [script.filename, '--config', config.filename, '--metrics', 'metrics.json']
    for (const patch of [{ gpuMs: 12.1 }, { vramMb: 2049 }, { fps: 71 }, { fps: undefined }, { gpuMs: true }]) {
      write('metrics.json', JSON.stringify({ ...metrics, ...patch }))
      python(1, ...args)
    }
    write('metrics.json', JSON.stringify(metrics))
    python(0, ...args)
    const apk = ['--apk', 'test.apk']
    const arm64 = { 'lib/arm64-v8a/lib.so': new Uint8Array() }
    const armv7 = { 'lib/armeabi-v7a/lib.so': new Uint8Array() }
    write('test.apk', zipSync(arm64))
    python(0, ...args, ...apk)
    write('test.apk', zipSync({ ...arm64, ...armv7 }))
    python(1, script.filename, ...apk)
    write(config.filename, generateXrCiBundle({ ...quest, disallowArmv7: false })[2].content)
    python(0, script.filename, ...apk)
    write('test.apk', zipSync(armv7))
    python(1, script.filename, ...apk)
    write(config.filename, generateXrCiBundle({ ...quest, requireArm64: false, disallowArmv7: false, maxApkMb: 50 })[2].content)
    python(0, script.filename, ...apk)
    truncateSync(join(cwd, 'test.apk'), 51 * 1024 ** 2)
    writeFileSync(join(cwd, 'test.apk'), zipSync(armv7), { flag: 'a' })
    expect(python(1, script.filename, ...apk)).toBe('APK exceeds maxApkMb\n')
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

it('adds a baseline regression gate and step summary when enabled', () => {
  expect(xrRegressionLimits).toEqual({
    maxGpuRegressionPct: [1, 100],
    maxVramRegressionMb: [16, 2048],
    maxFpsDropPct: [1, 50],
  })
  expect(xrRegressionDefaults).toEqual({
    maxGpuRegressionPct: 10, maxVramRegressionMb: 128, maxFpsDropPct: 5,
  })
  const files = generateXrCiBundle({
    ...quest,
    enableRegressionGate: true,
    maxGpuRegressionPct: 999,
    maxVramRegressionMb: -5,
    maxFpsDropPct: NaN,
  })
  expect(files.map(file => file.filename)).toEqual([...paths, 'artifacts/baseline.sample.json'])
  expect(JSON.parse(files[2].content)).toMatchObject({
    ...quest,
    enableRegressionGate: true,
    maxGpuRegressionPct: 100,
    maxVramRegressionMb: 16,
    maxFpsDropPct: xrRegressionDefaults.maxFpsDropPct,
    writeStepSummary: true,
  })
  const yaml = files[0].content
  expect(yaml).toContain('--baseline artifacts/baseline.json')
  expect(yaml).toContain('--summary "$GITHUB_STEP_SUMMARY"')
  const baseline = JSON.parse(files[3].content)
  expect(Object.keys(baseline).sort()).toEqual(['fps', 'gpuMs', 'vramMb'])
  expect(baseline.gpuMs).toBeCloseTo(quest.maxGpuMs * 0.9, 1)
  expect(baseline.vramMb).toBeLessThan(quest.maxVramMb)
  expect(baseline.fps).toBeGreaterThan(quest.targetHz)

  const withoutSummary = generateXrCiBundle({
    ...quest, enableRegressionGate: true, maxGpuRegressionPct: 0, writeStepSummary: false,
  })
  expect(withoutSummary[0].content).toContain('--baseline artifacts/baseline.json')
  expect(withoutSummary[0].content).not.toContain('--summary')
  expect(JSON.parse(withoutSummary[2].content)).toMatchObject({
    enableRegressionGate: true, maxGpuRegressionPct: 1, writeStepSummary: false,
  })
})

it('keeps the legacy config and workflow when regression options are disabled', () => {
  const files = generateXrCiBundle({
    ...quest, enableRegressionGate: false, maxGpuRegressionPct: 10, writeStepSummary: true,
  })
  expect(files.map(file => file.filename)).toEqual(paths)
  expect(JSON.parse(files[2].content)).toEqual(quest)
  expect(files[0].content).not.toMatch(/--baseline|--summary/)
})

it('accepts exact regression limits and rejects each metric beyond its limit in Python', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'xr-ci-boundary-'))
  try {
    const [, script, config] = generateXrCiBundle({
      ...quest,
      enableRegressionGate: true,
      maxGpuRegressionPct: 10,
      maxVramRegressionMb: 128,
      maxFpsDropPct: 5,
    })
    mkdirSync(join(cwd, 'scripts'))
    writeFileSync(join(cwd, script.filename), script.content)
    writeFileSync(join(cwd, config.filename), config.content)
    writeFileSync(join(cwd, 'baseline.json'), JSON.stringify({ gpuMs: 8, vramMb: 1000, fps: 88 }))
    const metrics = { gpuMs: 8.8, vramMb: 1128, fps: 83.6 }
    function runChecker(current: typeof metrics) {
      writeFileSync(join(cwd, 'metrics.json'), JSON.stringify(current))
      return spawnSync('python3', [
        script.filename, '--config', config.filename,
        '--baseline', 'baseline.json', '--metrics', 'metrics.json',
      ], { cwd, encoding: 'utf8' })
    }

    const boundary = runChecker(metrics)
    expect(boundary.status, boundary.error?.message ?? boundary.stderr).toBe(0)
    for (const [patch, limit] of [
      [{ gpuMs: 8.80000000001 }, 'maxGpuRegressionPct'],
      [{ vramMb: 1128.0000000005 }, 'maxVramRegressionMb'],
      [{ fps: 83.5999999999 }, 'maxFpsDropPct'],
      [{ gpuMs: 8.81 }, 'maxGpuRegressionPct'],
      [{ vramMb: 1128.1 }, 'maxVramRegressionMb'],
      [{ fps: 83.5 }, 'maxFpsDropPct'],
    ] as const) {
      const result = runChecker({ ...metrics, ...patch })
      expect(result.status, result.error?.message ?? result.stderr).toBe(1)
      expect(result.stderr.trim().split('\n')).toEqual([expect.stringContaining(limit)])
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

it('enforces baseline regression gates and writes a step summary', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'xr-ci-regression-'))
  const write = (name: string, data: string | Uint8Array) => writeFileSync(join(cwd, name), data)
  function python(status: number, ...args: string[]) {
    const result = spawnSync('python3', args, { cwd, encoding: 'utf8' })
    expect(result.status, result.error?.message ?? result.stderr).toBe(status)
    expect(result.stderr).not.toContain('Traceback')
    return result.stderr
  }
  try {
    mkdirSync(join(cwd, 'scripts'))
    const files = generateXrCiBundle({
      ...quest,
      enableRegressionGate: true,
      maxGpuMs: 20,
      maxVramMb: 4096,
      maxGpuRegressionPct: 6,
      maxVramRegressionMb: 110,
      maxFpsDropPct: 4,
    })
    write(files[1].filename, files[1].content)
    write(files[2].filename, files[2].content)
    python(0, '-m', 'py_compile', files[1].filename)
    const baseline = { gpuMs: 10, vramMb: 1000, fps: 90 }
    const metrics = { gpuMs: 10.5, vramMb: 1100, fps: 88 }
    write('baseline.json', JSON.stringify(baseline))
    write('metrics.json', JSON.stringify(metrics))
    const args = [
      files[1].filename, '--config', files[2].filename,
      '--metrics', 'metrics.json', '--baseline', 'baseline.json',
    ]
    write('summary.md', 'Previous step\n')
    python(0, ...args, '--summary', 'summary.md')
    const summary = readFileSync(join(cwd, 'summary.md'), 'utf8')
    expect(summary).toMatch(/^Previous step\n/)
    expect(summary).toContain('## XR budget gate: PASS')
    expect(summary).toContain('| Metric | Baseline | Current | Budget | Status |')
    expect(summary).toContain('| GPU (ms) | 10 | 10.5 | +6% | PASS |')
    expect(summary).toContain('| VRAM (MB) | 1000 | 1100 | +110 MB | PASS |')
    expect(summary).toContain('| FPS | 90 | 88 | -4% | PASS |')

    for (const [patch, limit] of [
      [{ gpuMs: 10.8 }, 'maxGpuRegressionPct'],
      [{ vramMb: 1120 }, 'maxVramRegressionMb'],
      [{ fps: 86 }, 'maxFpsDropPct'],
    ] as const) {
      write('metrics.json', JSON.stringify({ ...metrics, ...patch }))
      expect(python(1, ...args, '--summary', 'summary.md')).toContain(limit)
    }
    expect(readFileSync(join(cwd, 'summary.md'), 'utf8')).toContain('| GPU (ms) | 10 | 10.8 | +6% | FAIL |')
    expect(readFileSync(join(cwd, 'summary.md'), 'utf8')).toContain('## XR budget gate: FAIL')

    write(files[2].filename, JSON.stringify(quest))
    write('metrics.json', JSON.stringify({ gpuMs: 10.8, vramMb: 1120, fps: 86 }))
    python(0, ...args, '--summary', '')

    const invalidBaselines = [
      JSON.stringify({ ...baseline, gpuMs: true }),
      '{"gpuMs": NaN, "vramMb": 1000, "fps": 90}',
      '{"gpuMs": 10, "vramMb": Infinity, "fps": 90}',
      JSON.stringify({ ...baseline, gpuMs: -1 }),
      JSON.stringify([baseline]),
      '{',
    ]
    write('metrics.json', JSON.stringify(metrics))
    for (const invalid of invalidBaselines) {
      write('baseline.json', invalid)
      python(1, ...args)
    }

    write('baseline.json', JSON.stringify({ gpuMs: 0, vramMb: 1000, fps: 0 }))
    write('metrics.json', JSON.stringify({ ...metrics, gpuMs: 10 }))
    python(1, ...args)
    write('metrics.json', JSON.stringify({ ...metrics, gpuMs: 0 }))
    python(0, ...args)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
