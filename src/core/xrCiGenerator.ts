import { engines, type Engine } from './actionMap'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'
import { clamp } from './spatialMath'

export const xrTargets = { quest: 'Quest', pcvr: 'PCVR', webxr: 'WebXR' }
export const xrRates = [72, 90, 120] as const
export const xrLimits = {
  maxGpuMs: [2, 20],
  maxApkMb: [50, 4000],
  maxVramMb: [128, 4096],
} as const

export interface XrCiInput {
  projectName: string
  engine: Engine
  target: keyof typeof xrTargets
  targetHz: typeof xrRates[number]
  maxGpuMs: number
  maxApkMb: number
  maxVramMb: number
  requireArm64: boolean
  disallowArmv7: boolean
  runHeadlessTests: boolean
}

const quest: XrCiInput = {
  projectName: 'ForgeXR', engine: 'unity', target: 'quest', targetHz: 72,
  maxGpuMs: 12, maxApkMb: 1000, maxVramMb: 2048,
  requireArm64: true, disallowArmv7: true, runHeadlessTests: true,
}

export const XR_CI_PRESETS: { label: string; input: XrCiInput }[] = [
  { label: 'Quest 3 Unity VRC ゲート', input: quest },
  { label: 'PCVR Unreal 90Hz ゲート', input: {
    ...quest, engine: 'unreal', target: 'pcvr', targetHz: 90, maxGpuMs: 10, maxVramMb: 4096,
    requireArm64: false, disallowArmv7: false,
  } },
  { label: 'WebXR Three.js Playwright ゲート', input: {
    ...quest, engine: 'webxr', target: 'webxr', maxGpuMs: 11, maxVramMb: 1024,
    requireArm64: false, disallowArmv7: false,
  } },
]

export function normalizeXrCi(input: XrCiInput): XrCiInput {
  function limit(key: keyof typeof xrLimits) {
    const [min, max] = xrLimits[key]
    return clamp(Number.isFinite(input[key]) ? input[key] : quest[key], min, max)
  }
  return {
    projectName: safeName(input.projectName),
    engine: Object.keys(engines).includes(input.engine) ? input.engine : quest.engine,
    target: Object.keys(xrTargets).includes(input.target) ? input.target : quest.target,
    targetHz: xrRates.includes(input.targetHz) ? input.targetHz : quest.targetHz,
    maxGpuMs: limit('maxGpuMs'),
    maxApkMb: limit('maxApkMb'),
    maxVramMb: limit('maxVramMb'),
    requireArm64: input.requireArm64 === true,
    disallowArmv7: input.disallowArmv7 === true,
    runHeadlessTests: input.runHeadlessTests === true,
  }
}

function testSteps({ engine, projectName }: XrCiInput) {
  if (engine === 'webxr') return `      # Set the required packageManager field in package.json (pnpm@<version>).
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: pnpm install --frozen-lockfile
      - run: pnpm exec playwright install --with-deps
      - name: WebXR Playwright
        run: pnpm test && pnpm build
`
  const commands = {
    unity: 'Unity -batchmode -nographics -projectPath "$PWD" -runTests -testPlatform EditMode -testResults results.xml -logFile -',
    godot: 'godot --headless --path . --script res://tests/run.gd',
    unreal: `UnrealEditor-Cmd "$PWD/${projectName}.uproject" -unattended -nullrhi -nosound -ExecCmds="Automation RunTests Project; Quit" -TestExit="Automation Test Queue Empty" -stdout`,
  }
  return `      - name: ${engines[engine]} headless tests
        run: ${commands[engine]}
`
}

function workflow(input: XrCiInput) {
  const native = input.runHeadlessTests && input.engine !== 'webxr'
  const usesApk = input.target === 'quest' && input.engine !== 'webxr'
  return `name: XR preflight - ${input.projectName}
on: [pull_request, push]
permissions:
  contents: read

jobs:
  xr-preflight:
    runs-on: ${native ? `[self-hosted, linux, ${input.engine}]` : 'ubuntu-latest'}
    timeout-minutes: 30
    steps:
      - uses: actions/checkout@v4
        with:
          persist-credentials: false
      - uses: actions/setup-python@v5
        with:
          python-version: '3.x'
${input.runHeadlessTests ? testSteps(input) : ''}      # Produce or download the measured artifacts before this step.
      - name: XR budget gate
        run: python3 scripts/check_xr_budget.py --config xr-budget.config.json --metrics artifacts/metrics.json${usesApk ? ' --apk artifacts/app.apk' : ''}
`
}

const checker = `#!/usr/bin/env python3
import argparse
import json
import math
import sys
import zipfile
from pathlib import Path


def check_apk(path, config, errors):
    if path.stat().st_size > config["maxApkMb"] * 1024**2:
        errors.append("APK exceeds maxApkMb")
    with zipfile.ZipFile(path) as apk:
        names = apk.namelist()
        if config["requireArm64"] and not any(
            n.startswith("lib/arm64-v8a/") and not n.endswith("/") for n in names
        ):
            errors.append("Missing lib/arm64-v8a/")
        if config["disallowArmv7"] and any(n.startswith("lib/armeabi-v7a/") for n in names):
            errors.append("Forbidden lib/armeabi-v7a/")


def check_metrics(path, config, errors):
    metrics = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(metrics, dict):
        raise ValueError("Expected a metrics object")
    for key, limit, minimum in [
        ("gpuMs", config["maxGpuMs"], False),
        ("vramMb", config["maxVramMb"], False),
        ("fps", config["targetHz"], True),
    ]:
        value = metrics.get(key)
        if type(value) not in (int, float) or not math.isfinite(value) or value < 0:
            errors.append(f"Missing or invalid {key}")
        elif (value < limit if minimum else value > limit):
            errors.append(f"{key} = {value}, expected {'>=' if minimum else '<='} {limit}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=Path("xr-budget.config.json"))
    parser.add_argument("--apk", type=Path)
    parser.add_argument("--metrics", type=Path)
    args = parser.parse_args()
    errors = []
    try:
        config = json.loads(args.config.read_text(encoding="utf-8"))
        if args.apk and config["target"] == "quest":
            check_apk(args.apk, config, errors)
        elif not args.metrics:
            errors.append("Provide --metrics or a Quest --apk")
        if args.metrics:
            check_metrics(args.metrics, config, errors)
    except (OSError, ValueError, KeyError, TypeError, OverflowError, zipfile.BadZipFile) as exc:
        errors.append(str(exc))
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
`

export function generateXrCiBundle(input: XrCiInput): GeneratedFile[] {
  const config = normalizeXrCi(input)
  return [
    { filename: '.github/workflows/xr-preflight-ci.yml', language: 'yaml', content: workflow(config) },
    { filename: 'scripts/check_xr_budget.py', language: 'python', content: checker },
    { filename: 'xr-budget.config.json', language: 'json', content: JSON.stringify(config, null, 2) + '\n' },
  ]
}
