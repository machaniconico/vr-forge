import { afterEach, expect, it, vi } from 'vitest'
import { startPreview } from '../spatialPreview'

const params = {
  x: 0, y: 1, z: -2, distanceModel: 'inverse', refDistance: 1, maxDistance: 10, rolloffFactor: 1, occlusionDb: 0,
} as const

afterEach(() => { vi.unstubAllGlobals() })

function mockAudio() {
  const close = vi.fn(async () => {})
  const resume = vi.fn(async () => {})
  const connect = (node: unknown) => node
  const source = { connect, start: vi.fn(), stop: vi.fn() }
  const samples = new Float32Array(8000)
  const positionX = { value: 0 }
  const setTargetAtTime = vi.fn()
  vi.stubGlobal('AudioContext', class {
    close = close
    resume = resume
    sampleRate = samples.length
    currentTime = 0
    createBuffer = () => ({ getChannelData: () => samples })
    createBufferSource = () => source
    createGain = () => ({ connect, gain: { setTargetAtTime } })
  })
  vi.stubGlobal('PannerNode', class {
    constructor(_: unknown, options: PannerOptions) { expect(options.panningModel).toBe('HRTF') }
    connect = connect
    positionX = positionX
    positionY = {}
    positionZ = {}
  })
  return { source, close, resume, positionX, setTargetAtTime, samples }
}

it.each(['sine', 'pulse', 'click'] as const)('starts, updates and releases the looping %s signal', async tone => {
  const { source, close, positionX, setTargetAtTime, samples } = mockAudio()
  const preview = startPreview(tone, params)
  await preview.ready
  expect(samples.some(v => v !== 0)).toBe(true)
  expect(source.start).toHaveBeenCalledOnce()
  preview.update({ ...params, x: 4, occlusionDb: -20 })
  expect(positionX.value).toBe(4)
  expect(setTargetAtTime.mock.lastCall?.[0]).toBeCloseTo(0.01)
  preview.stop()
  expect(source.stop).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledOnce()
})

it('closes the context if HRTF is unavailable', () => {
  const { close } = mockAudio()
  vi.stubGlobal('PannerNode', undefined)
  expect(() => startPreview('sine', params)).toThrow()
  expect(close).toHaveBeenCalledOnce()
})

it('cleans up exactly once when resume rejects after a stop', async () => {
  const { close, resume, source } = mockAudio()
  resume.mockRejectedValueOnce(new Error('blocked'))
  const preview = startPreview('click', params)
  preview.stop()
  await expect(preview.ready).rejects.toThrow('blocked')
  expect(close).toHaveBeenCalledOnce()
  expect(source.stop).toHaveBeenCalledOnce()
})
