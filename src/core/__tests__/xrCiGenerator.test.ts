import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { generateXrCiBundle, XR_CI_PRESETS, type XrCiInput } from '../xrCiGenerator'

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
