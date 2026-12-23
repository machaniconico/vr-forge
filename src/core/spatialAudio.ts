import type { Engine } from './actionMap'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'
import { clamp, convertVector, type Vector3 } from './spatialMath'

export interface SpatialAudioParams extends Vector3 {
  distanceModel: 'inverse' | 'linear' | 'exponential'
  refDistance: number
  maxDistance: number
  rolloffFactor: number
  occlusionDb: number
}

export const spatialRanges = {
  x: [-10, 10], y: [-10, 10], z: [-10, 10],
  refDistance: [0.1, 10], maxDistance: [1, 50], rolloffFactor: [0, 5], occlusionDb: [-24, 0],
} as const

export function normalizeSpatial(p: SpatialAudioParams) {
  const result = { ...p }
  for (const key of Object.keys(spatialRanges) as (keyof typeof spatialRanges)[]) {
    const [min, max] = spatialRanges[key]
    result[key] = clamp(Number.isNaN(p[key]) ? 0 : p[key], min, max)
  }
  return result
}

// Web Audio DistanceModelType. Only linear uses maxDistance.
export function computeSpatialGain(distance: number, params: SpatialAudioParams) {
  const { distanceModel, refDistance: ref, maxDistance: max, rolloffFactor: f, occlusionDb } = normalizeSpatial(params)
  const d = Math.max(0, distance || 0)
  let gain = 1
  if (distanceModel === 'linear') {
    const lo = Math.min(ref, max)
    const fraction = ref === max ? 1 : clamp((d - lo) / Math.abs(max - ref), 0, 1)
    gain -= Math.min(1, f) * fraction
  } else if (d > ref && f > 0) {
    gain = distanceModel === 'inverse' ? ref / (ref + f * (d - ref)) : (d / ref) ** -f
  }
  return gain * 10 ** (occlusionDb / 20)
}

export function sampleAttenuationCurve(params: SpatialAudioParams, steps = 100) {
  const count = clamp(Math.floor(steps || 1), 1, 4096)
  const { maxDistance } = normalizeSpatial(params)
  return Array.from({ length: count + 1 }, (_, i) => {
    const distance = maxDistance * i / count
    return { distance, gain: computeSpatialGain(distance, params) }
  })
}

export function generateSpatialAudioExport(params: SpatialAudioParams, engine: Engine, name: string): GeneratedFile {
  const id = safeName(name) + 'Spatial'
  const p = normalizeSpatial(params)
  const { x, y, z, distanceModel, refDistance, maxDistance, rolloffFactor, occlusionDb } = p
  const gain = 10 ** (occlusionDb / 20)
  if (engine === 'webxr') return { filename: id + '.ts', language: 'typescript', content:
`export function connect${id}(ctx: AudioContext, source: AudioNode) {
  const panner = new PannerNode(ctx, {
    panningModel: 'HRTF', distanceModel: '${distanceModel}',
    positionX: ${x}, positionY: ${y}, positionZ: ${z},
    refDistance: ${refDistance}, maxDistance: ${maxDistance}, rolloffFactor: ${rolloffFactor}
  })
  const occlusion = new GainNode(ctx, { gain: 10 ** (${occlusionDb} / 20) })
  source.connect(panner).connect(occlusion).connect(ctx.destination)
  return panner
}` }

  const info = `${distanceModel}, ref ${refDistance} m, max ${maxDistance} m, rolloff ${rolloffFactor}, ${occlusionDb} dB`
  const distances = [0]
  if (refDistance < maxDistance) {
    const intervals = 32
    const ratio = maxDistance / refDistance
    for (let i = 0; i < intervals; i++) distances.push(refDistance * ratio ** (i / intervals))
  }
  distances.push(maxDistance)

  // Deduplicate at engine float precision and reserve time 1 for the endpoint.
  const lastTimeBeforeEnd = 1 - 2 ** -24
  const samples = new Map<number, number>()
  for (const distance of distances) {
    const t = distance === maxDistance ? 1 : Math.min(Math.fround(distance / maxDistance), lastTimeBeforeEnd)
    if (!samples.has(t)) samples.set(t, Math.fround(computeSpatialGain(distance, p)))
  }
  const curve = [...samples].map(([t, value]) => ({ t, value }))
  const formatFloat = (value: number) => +Math.fround(value).toPrecision(9)
  if (engine === 'unity') {
    const pos = convertVector(p, 'openxr', 'unity')
    const slopes = curve.slice(1).map((next, i) => (next.value - curve[i].value) / (next.t - curve[i].t))
    const keyframes = curve.map(({ t, value }, i) => {
      const args = [t, value, slopes[i - 1] ?? 0, slopes[i] ?? 0].map(v => `${formatFloat(v)}f`)
      return `            new Keyframe(${args.join(', ')})`
    })
    return { filename: id + '.cs', language: 'csharp', content:
`using UnityEngine;

// ${info}. Attach to a child of the listener.
[RequireComponent(typeof(AudioSource))]
public class ${id} : MonoBehaviour {
    void Awake() {
        transform.localPosition = new Vector3(${pos.x}f, ${pos.y}f, ${pos.z}f);
        var source = GetComponent<AudioSource>();
        source.spatialBlend = 1f;
        source.spatialize = true;
        source.minDistance = 0f;
        source.maxDistance = ${maxDistance}f;
        source.rolloffMode = AudioRolloffMode.Custom;
        source.SetCustomCurve(AudioSourceCurveType.CustomRolloff, new AnimationCurve(
${keyframes.join(',\n')}
        ));
    }
}` }
  }
  if (engine === 'unreal') {
    const pos = convertVector(p, 'openxr', 'unreal', { unrealCentimeters: true })
    return { filename: id + '.txt', language: 'ini', content:
`; Sound Attenuation / ${id}
; ${info}
; Relative location (cm) = (X=${pos.x}, Y=${pos.y}, Z=${pos.z})
bSpatialize=True
SpatializationAlgorithm=SPATIALIZATION_HRTF
bAttenuate=True
AttenuationShape=Sphere
AttenuationShapeExtents=(X=0,Y=0,Z=0)
FalloffDistance=${maxDistance * 100}
DistanceAlgorithm=Custom
; CustomAttenuationCurve (time, value)
${curve.map(k => `(Time=${formatFloat(k.t)},Value=${formatFloat(k.value)})`).join('\n')}` }
  }
  return { filename: id + '.gd', language: 'gdscript', content:
`extends AudioStreamPlayer3D
# ${info}. Parent to the listener.
func _ready():
    position = Vector3(${x}, ${y}, ${z})
    attenuation_model = ATTENUATION_DISABLED
    max_distance = 0.0

func _process(_delta):
    var d = position.length()
    var gain: float = ${gain}
    ${distanceModel === 'linear'
      ? refDistance === maxDistance ? `gain *= ${1 - Math.min(1, rolloffFactor)}`
        : `gain *= 1.0 - ${Math.min(1, rolloffFactor)} * clampf(inverse_lerp(${Math.min(refDistance, maxDistance)}, ${Math.max(refDistance, maxDistance)}, d), 0.0, 1.0)`
      : distanceModel === 'inverse'
        ? `gain *= ${refDistance} / (${refDistance} + ${rolloffFactor} * maxf(0.0, d - ${refDistance}))`
        : `gain *= pow(maxf(1.0, d / ${refDistance}), -${rolloffFactor})`}
    volume_db = linear_to_db(gain)` }
}
