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

export const xrRegressionLimits = {
  maxGpuRegressionPct: [1, 100],
  maxVramRegressionMb: [16, 2048],
  maxFpsDropPct: [1, 50],
} as const

export const xrRegressionDefaults = {
  maxGpuRegressionPct: 10,
  maxVramRegressionMb: 128,
  maxFpsDropPct: 5,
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
  enableRegressionGate?: boolean
  maxGpuRegressionPct?: number
  maxVramRegressionMb?: number
  maxFpsDropPct?: number
  writeStepSummary?: boolean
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
  function regressionLimit(key: keyof typeof xrRegressionLimits) {
    const [min, max] = xrRegressionLimits[key]
    const value = input[key]
    return clamp(typeof value === 'number' && Number.isFinite(value) ? value : xrRegressionDefaults[key], min, max)
  }
  const base: XrCiInput = {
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
  if (input.enableRegressionGate !== true) return base
  return {
    ...base,
    enableRegressionGate: true,
    maxGpuRegressionPct: regressionLimit('maxGpuRegressionPct'),
    maxVramRegressionMb: regressionLimit('maxVramRegressionMb'),
    maxFpsDropPct: regressionLimit('maxFpsDropPct'),
    writeStepSummary: input.writeStepSummary !== false,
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
  const regressionArgs = input.enableRegressionGate === true
    ? ` --baseline artifacts/baseline.json${input.writeStepSummary ? ' --summary "$GITHUB_STEP_SUMMARY"' : ''}`
    : ''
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
${input.enableRegressionGate === true ? '      # Provide a measured reference at artifacts/baseline.json.\n' : ''}      - name: XR budget gate
        run: python3 scripts/check_xr_budget.py --config xr-budget.config.json --metrics artifacts/metrics.json${usesApk ? ' --apk artifacts/app.apk' : ''}${regressionArgs}
`
}

const checker = `#!/usr/bin/env python3
import argparse
import json
import math
import sys
import zipfile
from decimal import Decimal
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


METRIC_BUDGETS = (
    ("gpuMs", "GPU (ms)", "maxGpuMs", "<="),
    ("vramMb", "VRAM (MB)", "maxVramMb", "<="),
    ("fps", "FPS", "targetHz", ">="),
)


def valid_metric(value):
    return type(value) in (int, float) and math.isfinite(value) and value >= 0


def check_metrics(path, config, errors, failed_metrics):
    metrics = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(metrics, dict):
        raise ValueError("Expected a metrics object")
    for key, _, budget, operator in METRIC_BUDGETS:
        limit = config[budget]
        value = metrics.get(key)
        if not valid_metric(value):
            errors.append(f"Missing or invalid {key}")
            failed_metrics.add(key)
            metrics[key] = None
        elif (value < limit if operator == ">=" else value > limit):
            errors.append(f"{key} = {value}, expected {operator} {limit}")
            failed_metrics.add(key)
    return metrics


def load_baseline(path):
    baseline = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(baseline, dict):
        raise ValueError("Expected a baseline object")
    for key, _, _, _ in METRIC_BUDGETS:
        if not valid_metric(baseline.get(key)):
            raise ValueError(f"Missing or invalid baseline {key}")
    return baseline


def regression_limit(config, key, default):
    value = config.get(key, default)
    if type(value) in (int, float) and 0 <= value <= sys.float_info.max:
        return value
    return default


def d(x):
    return Decimal(str(x))


def regression_errors(metrics, baseline, limits):
    max_gpu = limits["gpuMs"]
    max_vram = limits["vramMb"]
    max_fps = limits["fps"]

    gpu = metrics["gpuMs"]
    base_gpu = baseline["gpuMs"]
    if gpu is not None:
        if base_gpu == 0:
            if gpu > 0:
                yield "gpuMs", f"gpuMs regression from zero baseline to {gpu}"
        elif (d(gpu) - d(base_gpu)) * 100 > d(max_gpu) * d(base_gpu):
            gpu_pct = (d(gpu) - d(base_gpu)) * 100 / d(base_gpu)
            yield "gpuMs", f"gpuMs regression {gpu_pct:.2f}% exceeds maxGpuRegressionPct {max_gpu}"

    vram = metrics["vramMb"]
    if vram is not None:
        vram_delta = d(vram) - d(baseline["vramMb"])
        if vram_delta > d(max_vram):
            yield "vramMb", f"vramMb increase {vram_delta} exceeds maxVramRegressionMb {max_vram}"

    fps = metrics["fps"]
    base_fps = baseline["fps"]
    if fps is not None and base_fps > 0:
        if (d(base_fps) - d(fps)) * 100 > d(max_fps) * d(base_fps):
            fps_drop = (d(base_fps) - d(fps)) * 100 / d(base_fps)
            yield "fps", f"fps drop {fps_drop:.2f}% exceeds maxFpsDropPct {max_fps}"


def write_summary(path, config, metrics, baseline, limits, status, failed_metrics):
    lines = [
        f"## XR budget gate: {status}",
        "",
        "| Metric | Baseline | Current | Budget | Status |",
        "| --- | --- | --- | --- | --- |",
    ]
    regression_budgets = {
        "gpuMs": f"+{limits.get('gpuMs')}%",
        "vramMb": f"+{limits.get('vramMb')} MB",
        "fps": f"-{limits.get('fps')}%",
    } if limits else {}
    for key, label, budget_key, operator in METRIC_BUDGETS:
        base = baseline.get(key, "-")
        current = metrics.get(key)
        limit = config.get(budget_key) if isinstance(config, dict) else None
        budget = regression_budgets.get(key, f"{operator} {limit}" if type(limit) in (int, float) else "-")
        row_status = "FAIL" if key in failed_metrics else ("PASS" if current is not None else "-")
        lines.append(f"| {label} | {base} | {current if current is not None else '-'} | {budget} | {row_status} |")
    with Path(path).open("a", encoding="utf-8") as handle:
        handle.write("\\n" + "\\n".join(lines) + "\\n\\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--config", type=Path, default=Path("xr-budget.config.json"))
    parser.add_argument("--apk", type=Path)
    parser.add_argument("--metrics", type=Path)
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--summary")
    args = parser.parse_args()
    errors = []
    config = {}
    metrics = {}
    baseline = {}
    limits = {}
    failed_metrics = set()
    try:
        config = json.loads(args.config.read_text(encoding="utf-8"))
        if args.apk and config["target"] == "quest":
            check_apk(args.apk, config, errors)
        elif not args.metrics:
            errors.append("Provide --metrics or a Quest --apk")
        if args.metrics:
            metrics = check_metrics(args.metrics, config, errors, failed_metrics)
        if args.baseline:
            baseline = load_baseline(args.baseline)
            if not args.metrics:
                errors.append("Provide --metrics with --baseline")
            else:
                limits = {
                    "gpuMs": regression_limit(config, "maxGpuRegressionPct", ${xrRegressionDefaults.maxGpuRegressionPct}),
                    "vramMb": regression_limit(config, "maxVramRegressionMb", ${xrRegressionDefaults.maxVramRegressionMb}),
                    "fps": regression_limit(config, "maxFpsDropPct", ${xrRegressionDefaults.maxFpsDropPct}),
                }
                for key, error in regression_errors(metrics, baseline, limits):
                    errors.append(error)
                    failed_metrics.add(key)
    except (OSError, ValueError, KeyError, TypeError, OverflowError, zipfile.BadZipFile) as exc:
        errors.append(str(exc))
    if args.summary:
        try:
            status = "FAIL" if errors else "PASS"
            write_summary(args.summary, config, metrics, baseline, limits, status, failed_metrics)
        except (OSError, ValueError) as exc:
            errors.append(str(exc))
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
`

export function generateXrCiBundle(input: XrCiInput): GeneratedFile[] {
  const config = normalizeXrCi(input)
  const files: GeneratedFile[] = [
    { filename: '.github/workflows/xr-preflight-ci.yml', language: 'yaml', content: workflow(config) },
    { filename: 'scripts/check_xr_budget.py', language: 'python', content: checker },
    { filename: 'xr-budget.config.json', language: 'json', content: JSON.stringify(config, null, 2) + '\n' },
  ]
  if (config.enableRegressionGate === true) {
    const baseline = {
      gpuMs: Number((config.maxGpuMs * 0.9).toFixed(2)),
      vramMb: Math.round(config.maxVramMb * 0.9),
      fps: Math.round(config.targetHz * 1.1),
    }
    files.push({
      filename: 'artifacts/baseline.sample.json',
      language: 'json',
      content: JSON.stringify(baseline, null, 2) + '\n',
    })
  }
  return files
}
