import type { SpatialAudioParams } from '@/core/spatialAudio'

export const tones = { sine: 'サイン波', pulse: 'パルス', click: 'クリック音' }
export type Tone = keyof typeof tones

// One seamless second of mono audio. The buffer loops without JS timers.
function testSignal(ctx: AudioContext, tone: Tone) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let i = 0; i < samples.length; i++) {
    const t = i / ctx.sampleRate
    const phase = t % 0.5
    const envelope = tone === 'sine' ? 1 : tone === 'click' ? Math.exp(-phase * 220)
      : Math.max(0, Math.min(1, phase * 200, (0.14 - phase) * 200))
    samples[i] = envelope * Math.sin(2 * Math.PI * (tone === 'click' ? 1600 : 440) * t)
  }
  return buffer
}

export function startPreview(tone: Tone, params: SpatialAudioParams) {
  const ctx = new AudioContext()
  let source: AudioBufferSourceNode | undefined
  let stopped = false
  function stop() {
    if (stopped) return
    stopped = true
    try { source?.stop() } catch { /* 起動前の失敗 */ }
    void ctx.close().catch(() => {})
  }
  try {
    const panner = new PannerNode(ctx, { panningModel: 'HRTF' })
    const volume = ctx.createGain()
    volume.gain.value = 0
    const update = (p: SpatialAudioParams) => {
      panner.positionX.value = p.x
      panner.positionY.value = p.y
      panner.positionZ.value = p.z
      panner.distanceModel = p.distanceModel
      panner.refDistance = p.refDistance
      panner.maxDistance = p.maxDistance
      panner.rolloffFactor = p.rolloffFactor
      volume.gain.setTargetAtTime(0.1 * 10 ** (p.occlusionDb / 20), ctx.currentTime, 0.01)
    }
    update(params)
    source = ctx.createBufferSource()
    source.buffer = testSignal(ctx, tone)
    source.loop = true
    source.connect(panner).connect(volume).connect(ctx.destination)
    source.start()
    const ready = ctx.resume().catch(error => {
      stop()
      throw error
    })
    return { update, stop, ready }
  } catch (error) {
    stop()
    throw error
  }
}
