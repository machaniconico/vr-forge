import type { GeneratedFile } from './generators'
import { safeName } from './safeName'
import { clamp } from './spatialMath'

export interface HapticKeyframe { timeMs: number; amplitude: number; frequencyHz: number }
const preset = (label: string, points: [number, number, number][]) => ({
  label, keyframes: points.map(([timeMs, amplitude, frequencyHz]) => ({ timeMs, amplitude, frequencyHz })),
})

export const HAPTIC_PRESETS = {
  'ui-click': preset('UI クリック', [[0, 0, 220], [5, 0.8, 280], [32, 0, 160]]),
  grab: preset('掴み', [[0, 0, 100], [18, 0.65, 140], [65, 0.3, 95], [120, 0, 70]]),
  recoil: preset('銃リコイル', [[0, 1, 160], [24, 0.85, 90], [80, 0.25, 60], [180, 0, 40]]),
  'blade-hit': preset('剣の衝突', [[0, 1, 320], [24, 0.2, 200], [40, 0.7, 260], [210, 0, 140]]),
  'bow-draw': preset('弓の張り', [[0, 0, 45], [350, 0.2, 80], [950, 0.85, 190], [990, 0, 80]]),
  'alert-pulse': preset('警告パルス', [[0, 0, 120], [40, 1, 180], [160, 0, 120], [260, 0, 120], [300, 1, 180], [420, 0, 120]]),
}
export type HapticPreset = keyof typeof HAPTIC_PRESETS
export const hapticFormats = { 'meta-haptic': 'Meta Haptics', openxr: 'OpenXR', unity: 'Unity XRI', webxr: 'WebXR' }
export type HapticFormat = keyof typeof hapticFormats

export function normalizeHapticClip(input: readonly HapticKeyframe[]) {
  const keyframes = input.map(k => ({
    timeMs: clamp(Math.round(k.timeMs || 0), 0, 2147483647),
    amplitude: clamp(k.amplitude || 0, 0, 1),
    frequencyHz: clamp(k.frequencyHz || 0, 40, 320),
  })).sort((a, b) => a.timeMs - b.timeMs)
  return { keyframes, durationMs: keyframes.at(-1)?.timeMs ?? 0 }
}

function interpolate(a: HapticKeyframe, b: HapticKeyframe, timeMs: number): HapticKeyframe {
  const t = (timeMs - a.timeMs) / (b.timeMs - a.timeMs)
  return {
    timeMs,
    amplitude: a.amplitude + (b.amplitude - a.amplitude) * t,
    frequencyHz: a.frequencyHz + (b.frequencyHz - a.frequencyHz) * t,
  }
}

export function sampleHapticEnvelope(input: readonly HapticKeyframe[], timeMs: number): HapticKeyframe {
  const { keyframes, durationMs } = normalizeHapticClip(input)
  if (!keyframes.length) return { timeMs: 0, amplitude: 0, frequencyHz: 40 }
  const time = clamp(timeMs || 0, keyframes[0].timeMs, durationMs)
  const i = keyframes.findIndex(k => k.timeMs > time)
  return i < 0 ? keyframes.at(-1)! : interpolate(keyframes[i - 1], keyframes[i], time)
}

// Approximate each ramp with midpoint impulses, bounding code size even for long clips.
function impulses(frames: HapticKeyframe[]) {
  return frames.slice(1).flatMap((end, i) => {
    const start = frames[i]
    const length = end.timeMs - start.timeMs
    const count = Math.min(32, Math.ceil(length / 16))
    return Array.from({ length: count }, (_, j) => {
      const a = Math.round(length * j / count)
      const b = Math.round(length * (j + 1) / count)
      const sample = interpolate(start, end, start.timeMs + (a + b) / 2)
      return { ms: b - a, amp: +sample.amplitude.toFixed(5), hz: +sample.frequencyHz.toFixed(2) }
    })
  })
}

export function generateHapticExport(input: readonly HapticKeyframe[], format: HapticFormat, clipName: string): GeneratedFile {
  const name = safeName(clipName)
  const { keyframes, durationMs } = normalizeHapticClip(input)
  const first = keyframes[0] ?? { timeMs: 0, amplitude: 0, frequencyHz: 40 }
  if (first.timeMs > 0 || !keyframes.length) keyframes.unshift({ ...first, timeMs: 0 })
  if (!durationMs) keyframes.push({ ...first, timeMs: 1, amplitude: 0 })
  if (format === 'meta-haptic') return {
    filename: name + '.haptic', language: 'json',
    content: JSON.stringify({
      version: { major: 1, minor: 0, patch: 0 },
      metadata: { editor: 'VR Forge', description: name },
      signals: { continuous: { envelopes: {
        amplitude: keyframes.map(k => ({ time: k.timeMs / 1000, amplitude: k.amplitude })),
        frequency: keyframes.map(k => ({ time: k.timeMs / 1000, frequency: (k.frequencyHz - 40) / 280 })),
      } } },
    }, null, 2),
  }
  const pulses = impulses(keyframes)
  if (format === 'openxr') return { filename: name + '.cpp', language: 'cpp', content:
`#include <openxr/openxr.h>
#include <chrono>
#include <thread>

// Run outside the render loop.
void Play${name}(XrSession session, const XrHapticActionInfo& action) {
    struct Pulse { int ms; float amplitude, hz; };
    const Pulse pulses[] = {
${pulses.map(p => `        {${p.ms}, ${p.amp.toFixed(5)}f, ${p.hz.toFixed(2)}f},`).join('\n')}
    };
    for (auto p : pulses) {
        XrHapticVibration vibration{XR_TYPE_HAPTIC_VIBRATION};
        vibration.duration = XrDuration(p.ms) * 1000000;
        vibration.amplitude = p.amplitude;
        vibration.frequency = p.hz;
        if (XR_FAILED(xrApplyHapticFeedback(session, &action,
            reinterpret_cast<const XrHapticBaseHeader*>(&vibration)))) return;
        std::this_thread::sleep_for(std::chrono::milliseconds(p.ms));
    }
}` }
  if (format === 'unity') return { filename: name + 'Haptics.cs', language: 'csharp', content:
`using UnityEngine;
using System.Collections;
using UnityEngine.XR.Interaction.Toolkit.Inputs.Haptics;

public class ${name}Haptics : MonoBehaviour {
    public IEnumerator Play(HapticImpulsePlayer player) {
        var pulses = new (float seconds, float amplitude, float hz)[] {
${pulses.map(p => `            (${p.ms / 1000}f, ${p.amp}f, ${p.hz}f),`).join('\n')}
        };
        foreach (var p in pulses) {
            player.SendHapticImpulse(p.amplitude, p.seconds, p.hz);
            yield return new WaitForSecondsRealtime(p.seconds);
        }
    }
}` }
  return { filename: name + '.ts', language: 'typescript', content:
`type HapticPad = { hapticActuators?: readonly { pulse(value: number, ms: number): Promise<boolean> }[] }

export async function play${name}(gamepad: HapticPad) {
  if (!gamepad.hapticActuators?.[0]) return
  const pulses = [
${pulses.map(p => `    [${p.amp}, ${p.ms}],`).join('\n')}
  ]
  for (const [amplitude, ms] of pulses) {
    if (!await gamepad.hapticActuators[0].pulse(amplitude, ms)) break
  }
}` }
}
