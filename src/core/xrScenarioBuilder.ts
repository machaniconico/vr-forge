import { calculateFrameBudget, REFRESH_RATES } from './optics'
import { safeName } from './safeName'

interface Payloads {
  'pose-6dof': { x: number; y: number; z: number; pitch: number; yaw: number; roll: number }
  'hand-gesture': { hand: 'left' | 'right'; gesture: string; confidence: number }
  'osc-event': { address: string; value: number }
  'assert-budget': { maxGpuMs: number }
}
export type ScenarioTrackKind = keyof Payloads
export type ScenarioStep = {
  [K in ScenarioTrackKind]: { id: string; atMs: number; label: string; kind: K; payload: Payloads[K] }
}[ScenarioTrackKind]

export interface XrScenario {
  schemaVersion: 1
  name: string
  targetHz: typeof REFRESH_RATES[number]
  durationMs: number
  loop: boolean
  description: string
  steps: ScenarioStep[]
}

export function createScenarioStep(kind: ScenarioTrackKind, id: string, atMs: number): ScenarioStep {
  const base = { id, atMs }
  switch (kind) {
    case 'pose-6dof':
      return { ...base, kind, label: '正面', payload: { x: 0, y: 1.6, z: 0, pitch: 0, yaw: 0, roll: 0 } }
    case 'hand-gesture':
      return { ...base, kind, label: 'ピンチ', payload: { hand: 'right', gesture: 'pinch', confidence: 1 } }
    case 'osc-event':
      return { ...base, kind, label: '表情', payload: { address: '/avatar/parameters/Smile', value: 1 } }
    case 'assert-budget':
      return { ...base, kind, label: 'GPU 計測', payload: { maxGpuMs: 8 } }
  }
}

const pose = (atMs: number, label: string, x: number, z: number, yaw: number): ScenarioStep => ({
  kind: 'pose-6dof', id: 'pose-' + atMs, atMs, label, payload: { x, y: 1.6, z, pitch: 0, yaw, roll: 0 },
})
const hand = (atMs: number, label: string, confidence: number): ScenarioStep => ({
  kind: 'hand-gesture', id: 'hand-' + atMs, atMs, label, payload: { hand: 'right', gesture: 'pinch', confidence },
})
const osc = (atMs: number, value: number): ScenarioStep => ({
  kind: 'osc-event', id: 'osc-' + atMs, atMs, label: '笑顔 ' + value, payload: { address: '/avatar/parameters/Smile', value },
})
const budget = (atMs: number, maxGpuMs: number): ScenarioStep => ({
  kind: 'assert-budget', id: 'gpu-' + atMs, atMs, label: 'GPU 計測', payload: { maxGpuMs },
})

export const XR_SCENARIO_PRESETS: XrScenario[] = [
  {
    schemaVersion: 1, name: 'Quest 3 6DoF Sweep', targetHz: 90, durationMs: 5000, loop: false,
    description: '左右に視点を振り、各方向で GPU 時間を検証します。',
    steps: [pose(0, '正面', 0, 0, 0), pose(1000, '左', -0.3, 0, -60), budget(1500, 10),
      pose(3000, '右', 0.3, 0, 60), budget(3500, 10), pose(4500, '正面に戻る', 0, 0, 0)],
  },
  {
    schemaVersion: 1, name: 'OpenXR Pinch Occlusion', targetHz: 90, durationMs: 3000, loop: true,
    description: '遮蔽中の短い信頼度上昇によるピンチの誤検出を調べます。',
    steps: [hand(0, '解放', 0), hand(600, '遮蔽', 0.1), hand(900, '誤検出候補', 0.86),
      hand(930, '遮蔽継続', 0.05), hand(1600, 'ピンチ保持', 0.98), hand(2600, '解放', 0)],
  },
  {
    schemaVersion: 1, name: 'VRChat OSC Avatar', targetHz: 72, durationMs: 4000, loop: false,
    description: 'アバターの Smile パラメーターを段階的に変更して元に戻します。',
    steps: [osc(0, 0), osc(1000, 0.5), osc(2000, 1), osc(3500, 0)],
  },
  {
    schemaVersion: 1, name: 'MR Boundary Stress', targetHz: 120, durationMs: 4000, loop: false,
    description: '境界への接近時に手と OSC を同時入力し、描画負荷を確認します。',
    steps: [pose(0, '開始', 0, 0, 0), pose(1000, '境界に接近', 0, 1.8, 20),
      hand(1000, 'ピンチ', 1), osc(1000, 1), budget(1500, 8), hand(2500, '解放', 0),
      osc(2500, 0), pose(3000, '退避', 0, 0, 0), budget(3500, 8)],
  },
]

export function sortScenarioSteps(steps: readonly ScenarioStep[]) {
  return [...steps].sort((a, b) => a.atMs - b.atMs)
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function exact(obj: Record<string, unknown>, keys: string[]) {
  return Object.keys(obj).length === keys.length && keys.every(key => Object.hasOwn(obj, key))
}
const nonempty = (v: unknown): v is string => typeof v === 'string' && !!v.trim()
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const float = (v: unknown): v is number => finite(v) && Number.isFinite(Math.fround(v))

export function validateScenario(input: unknown) {
  const errors: string[] = []
  const warnings: string[] = []
  const countsByKind: Record<ScenarioTrackKind, number> = {
    'pose-6dof': 0, 'hand-gesture': 0, 'osc-event': 0, 'assert-budget': 0,
  }
  const s = record(input) ? input : {}
  if (!exact(s, ['schemaVersion', 'name', 'description', 'loop', 'durationMs', 'targetHz', 'steps'])
    || s.schemaVersion !== 1 || typeof s.description !== 'string' || typeof s.loop !== 'boolean')
    errors.push('スキーマ v1 の項目と型を確認してください')
  if (!nonempty(s.name)) errors.push('シナリオ名を入力してください')
  const hz = REFRESH_RATES.find(rate => rate === s.targetHz)
  if (!hz) errors.push('目標 Hz が不正です')
  const frameMs = hz ? calculateFrameBudget(hz).frameMs : Infinity
  const durationMs = finite(s.durationMs) && s.durationMs > 0 && s.durationMs <= 2147483647 ? s.durationMs : 0
  if (!durationMs) errors.push('再生時間は 0 より大きく 2147483647 ms 以下にしてください')
  const steps: unknown[] = Array.isArray(s.steps) ? s.steps : []
  if (!Array.isArray(s.steps)) errors.push('steps は配列で指定してください')
  const ids = new Set<string>()
  steps.forEach((step, i) => {
    const prefix = 'ステップ ' + (i + 1) + ' · '
    if (!record(step) || !exact(step, ['kind', 'id', 'label', 'atMs', 'payload']) || !record(step.payload)) {
      errors.push(prefix + '項目が不正です')
      return
    }
    if (!nonempty(step.id) || ids.has(step.id)) errors.push(prefix + '一意の ID が必要です')
    else ids.add(step.id)
    if (!nonempty(step.label)) errors.push(prefix + 'ラベルを入力してください')
    if (!finite(step.atMs) || step.atMs < 0 || step.atMs > durationMs) errors.push(prefix + '時刻が再生範囲外です')
    const p = step.payload
    switch (step.kind) {
      case 'pose-6dof':
        if (!exact(p, ['x', 'y', 'z', 'pitch', 'yaw', 'roll']) || !Object.values(p).every(float))
          errors.push(prefix + '位置と回転に有限の数値を指定してください')
        break
      case 'hand-gesture':
        if (!exact(p, ['hand', 'gesture', 'confidence']) || (p.hand !== 'left' && p.hand !== 'right')
          || !nonempty(p.gesture) || !finite(p.confidence) || p.confidence < 0 || p.confidence > 1)
          errors.push(prefix + '手、ジェスチャー、信頼度（0〜1）を確認してください')
        break
      case 'osc-event':
        if (!exact(p, ['address', 'value']) || typeof p.address !== 'string' || !/^\/[^\s\0]*$/.test(p.address) || !float(p.value))
          errors.push(prefix + 'OSC は / で始まる空白のないアドレスと数値が必要です')
        break
      case 'assert-budget':
        if (!exact(p, ['maxGpuMs']) || !finite(p.maxGpuMs) || p.maxGpuMs <= 0) errors.push(prefix + 'GPU 上限は正の数値にしてください')
        else if (p.maxGpuMs > frameMs) warnings.push(prefix + 'GPU 上限がフレーム予算 ' + frameMs.toFixed(2) + ' ms を超えています')
        break
      default:
        errors.push(prefix + '未知のトラックです')
        return
    }
    countsByKind[step.kind]++
  })
  const stats = { stepCount: steps.length, durationMs, totalFrames: Math.ceil(durationMs * (hz ?? 0) / 1000), countsByKind }
  return { valid: !errors.length, errors, warnings, stats }
}

export function parseScenarioJson(text: string) {
  try {
    const scenario: unknown = JSON.parse(text)
    const validation = validateScenario(scenario)
    if (validation.valid) return { ok: true as const, scenario: scenario as XrScenario, validation }
    return { ok: false as const, errors: validation.errors }
  } catch {
    return { ok: false as const, errors: ['JSON の形式を確認してください'] }
  }
}

export function generateReplayFiles(scenario: XrScenario) {
  const suffix = '.xr-scenario.json'
  const stem = safeName('XrReplay_' + scenario.name).slice(0, 64 - suffix.length).replace(/_$/, '')
  const filename = stem + suffix
  const node = `// Keep ${filename} beside this file. Pass --send to enable local OSC.
import { readFile } from 'node:fs/promises'
import { createSocket } from 'node:dgram'
import { setTimeout as sleep } from 'node:timers/promises'

const scenario = JSON.parse(await readFile(new URL('./${filename}', import.meta.url), 'utf8'))
const socket = process.argv.includes('--send') ? createSocket('udp4') : null
const steps = scenario.steps.sort((a, b) => a.atMs - b.atMs)

function sendFloat({ address, value }) {
  const offset = (Math.floor(Buffer.byteLength(address) / 4) + 1) * 4
  const packet = Buffer.alloc(offset + 8)
  packet.write(address)
  packet.write(',f', offset)
  packet.writeFloatBE(value, offset + 4)
  return new Promise((resolve, reject) => {
    socket.send(packet, 9000, '127.0.0.1', err => err ? reject(err) : resolve())
  })
}

console.log(socket ? 'OSC 127.0.0.1:9000' : 'dry-run')
try {
  do {
    const start = performance.now()
    async function until(ms) {
      const delay = start + ms - performance.now()
      if (delay > 0) await sleep(delay)
    }
    for (const step of steps) {
      await until(step.atMs)
      console.log(step.atMs, step.kind, step.label, step.payload)
      if (socket && step.kind === 'osc-event') await sendFloat(step.payload)
    }
    await until(scenario.durationMs)
  } while (scenario.loop)
} finally {
  socket?.close()
}
`
  const unity = `// Assign ${filename} and a replay rig in the Inspector.
// Enable Frame Timing Stats in Player Settings. Subscribe to Input for hand and OSC events.
using System.Collections;
using System.Linq;
using UnityEngine;

public sealed class ${stem} : MonoBehaviour
{
    [System.Serializable] public class Payload
    {
        public float x, y, z, pitch, yaw, roll, confidence, value;
        public double maxGpuMs;
        public string hand, gesture, address;
    }
    [System.Serializable] public class Step
    {
        public string id, kind, label;
        public double atMs;
        public Payload payload;
    }
    [System.Serializable] public class Scenario
    {
        public double durationMs;
        public bool loop;
        public Step[] steps;
    }

    public TextAsset scenarioJson;
    public Transform rig;
    public event System.Action<Step> Input;
    public int Failures { get; private set; }
    readonly FrameTiming[] timings = new FrameTiming[1];

    void Update() => FrameTimingManager.CaptureFrameTimings();

    IEnumerator Start()
    {
        var scenario = JsonUtility.FromJson<Scenario>(scenarioJson.text);
        var steps = scenario.steps.OrderBy(s => s.atMs).ToArray();
        // Let Update collect timings before any budget assertion at 0 ms.
        for (int frame = 0; frame < 5; frame++)
        {
            if (FrameTimingManager.GetLatestTimings(1, timings) > 0) break;
            yield return null;
        }
        do
        {
            double start = Time.realtimeSinceStartupAsDouble;
            foreach (var step in steps)
            {
                while ((Time.realtimeSinceStartupAsDouble - start) * 1000 < step.atMs)
                    yield return null;
                var p = step.payload;
                if (step.kind == "pose-6dof")
                    rig.SetLocalPositionAndRotation(new Vector3(p.x, p.y, p.z), Quaternion.Euler(p.pitch, p.yaw, p.roll));
                else if (step.kind == "assert-budget")
                {
                    double gpu = FrameTimingManager.GetLatestTimings(1, timings) > 0 ? timings[0].gpuFrameTime : 0;
                    if (!(gpu > 0 && gpu <= p.maxGpuMs))
                    {
                        Failures++;
                        Debug.LogError(step.label + (gpu > 0 ? " GPU ms " + gpu + " > " + p.maxGpuMs : " GPU timing unavailable"));
                    }
                }
                Input?.Invoke(step);
            }
            do { yield return null; }
            while ((Time.realtimeSinceStartupAsDouble - start) * 1000 < scenario.durationMs);
        } while (scenario.loop);
    }
}
`
  return [
    { filename, language: 'json', content: JSON.stringify(scenario, null, 2) },
    { filename: stem + '_replay.mjs', language: 'javascript', content: node },
    { filename: stem + '.cs', language: 'csharp', content: unity },
  ]
}
