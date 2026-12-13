import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isVideoCaptureSupported, recordCanvasLoop } from './videoCapture'

const stopTrack = vi.fn()
const captureStream = vi.fn(() => ({ getTracks: () => [{ stop: stopTrack }] }))
class FakeCanvas { captureStream = captureStream }
FakeCanvas.prototype.captureStream = captureStream
class FakeRecorder {
  static isTypeSupported = vi.fn((mime: string) => mime === 'video/webm;codecs=vp8')
  static current: FakeRecorder
  state = 'inactive'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: ((event: { error: Error }) => void) | null = null
  constructor(_stream: unknown, readonly options: MediaRecorderOptions) { FakeRecorder.current = this }
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    queueMicrotask(() => {
      this.ondataavailable?.({ data: new Blob(['webm']) })
      this.onstop?.()
    })
  }
}

const canvas = new FakeCanvas() as unknown as HTMLCanvasElement
describe('WebM canvas capture', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    vi.stubGlobal('HTMLCanvasElement', FakeCanvas)
    vi.stubGlobal('MediaRecorder', FakeRecorder)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('handles absent APIs and unsupported MIME types', () => {
    vi.stubGlobal('HTMLCanvasElement', undefined)
    expect(isVideoCaptureSupported()).toBe(false)
    vi.stubGlobal('HTMLCanvasElement', FakeCanvas)
    vi.stubGlobal('MediaRecorder', class { static isTypeSupported = () => false })
    expect(isVideoCaptureSupported()).toBe(false)
  })

  it.each([3, 5] as const)('records %s seconds at 30 FPS and cleans up after completion', async durationSec => {
    const onProgress = vi.fn()
    const result = recordCanvasLoop(canvas, { durationSec, fps: 30, onProgress })
    expect(captureStream).toHaveBeenCalledWith(30)
    expect(FakeRecorder.current.options.mimeType).toBe('video/webm;codecs=vp8')
    expect(FakeRecorder.isTypeSupported.mock.calls).toEqual([['video/webm;codecs=vp9'], ['video/webm;codecs=vp8']])
    expect(onProgress).toHaveBeenCalledWith(0)
    await vi.advanceTimersByTimeAsync(durationSec * 1000 - 1)
    expect(FakeRecorder.current.state).toBe('recording')
    await vi.advanceTimersByTimeAsync(1)
    const { blob, sizeBytes } = await result
    expect(blob.type).toBe('video/webm')
    expect(sizeBytes).toBe(4)
    expect(onProgress).toHaveBeenLastCalledWith(1)
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('can stop early and keep the available frames', async () => {
    const stop = new AbortController()
    const result = recordCanvasLoop(canvas, { durationSec: 5, fps: 30, stopSignal: stop.signal })
    await vi.advanceTimersByTimeAsync(800)
    stop.abort()
    await expect(result).resolves.toMatchObject({ sizeBytes: 4 })
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('aborts without retaining data and clears all timers and tracks', async () => {
    const abort = new AbortController()
    const result = recordCanvasLoop(canvas, { durationSec: 5, fps: 30, signal: abort.signal })
    abort.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cleans up when starting the recorder throws or an error event occurs', async () => {
    vi.spyOn(FakeRecorder.prototype, 'start').mockImplementationOnce(() => { throw new Error('start failed') })
    await expect(recordCanvasLoop(canvas, { durationSec: 3, fps: 30 })).rejects.toThrow('start failed')
    const result = recordCanvasLoop(canvas, { durationSec: 3, fps: 30 })
    FakeRecorder.current.onerror?.({ error: new Error('encoder failed') })
    await expect(result).rejects.toThrow('encoder failed')
    expect(stopTrack).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases tracks when the encoder never finishes stopping', async () => {
    vi.spyOn(FakeRecorder.prototype, 'stop').mockImplementation(function (this: FakeRecorder) { this.state = 'inactive' })
    const result = recordCanvasLoop(canvas, { durationSec: 3, fps: 30 })
    const assertion = expect(result).rejects.toThrow('タイムアウト')
    await vi.advanceTimersByTimeAsync(8000)
    await assertion
    expect(stopTrack).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
