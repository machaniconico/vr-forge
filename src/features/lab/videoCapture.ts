const webmTypes = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']

function supportedMime() {
  if (typeof HTMLCanvasElement === 'undefined' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function' ||
    typeof MediaRecorder !== 'function' || typeof MediaRecorder.isTypeSupported !== 'function') return undefined
  return webmTypes.find(type => MediaRecorder.isTypeSupported(type))
}

export function isVideoCaptureSupported() {
  return supportedMime() !== undefined
}

interface RecordingOptions {
  durationSec: 3 | 5
  fps: 30
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
  stopSignal?: AbortSignal
}

export async function recordCanvasLoop(canvas: HTMLCanvasElement, options: RecordingOptions) {
  const { durationSec, fps, onProgress, signal, stopSignal } = options
  signal?.throwIfAborted()
  const mimeType = supportedMime()
  if (!mimeType) throw new Error('この環境はキャンバスの WebM 録画に対応していません。')
  const stream = canvas.captureStream(fps)
  const tracks = stream.getTracks()
  try {
    return await new Promise<{ blob: Blob; sizeBytes: number }>((resolve, reject) => {
      const recorder = new MediaRecorder(stream, { mimeType })
      const chunks: Blob[] = []
      let endTimer: ReturnType<typeof setTimeout> | undefined
      let stopTimer: ReturnType<typeof setTimeout> | undefined
      let progressTimer: ReturnType<typeof setInterval> | undefined
      let settled = false
      function cleanup() {
        settled = true
        clearTimeout(endTimer)
        clearTimeout(stopTimer)
        clearInterval(progressTimer)
        signal?.removeEventListener('abort', abort)
        stopSignal?.removeEventListener('abort', stop)
        recorder.ondataavailable = recorder.onerror = recorder.onstop = null
      }
      function fail(error: unknown) {
        cleanup()
        try { if (recorder.state !== 'inactive') recorder.stop() } catch { /* The tracks are stopped in finally. */ }
        reject(error)
      }
      function abort() { fail(signal?.reason ?? new DOMException('録画をキャンセルしました。', 'AbortError')) }
      function stop() {
        if (settled || stopTimer !== undefined) return
        clearTimeout(endTimer)
        clearInterval(progressTimer)
        stopTimer = setTimeout(() => fail(new Error('WebM の書き出しがタイムアウトしました。')), 5000)
        try { if (recorder.state !== 'inactive') recorder.stop() } catch (error) { fail(error) }
      }
      function report(fraction: number) {
        try { onProgress?.(fraction) } catch (error) { fail(error) }
      }
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      recorder.onerror = event => fail('error' in event ? event.error : new Error('WebM の録画に失敗しました。'))
      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: 'video/webm' })
        if (!blob.size) {
          fail(new Error('録画データを取得できませんでした。'))
          return
        }
        cleanup()
        try {
          onProgress?.(1)
          resolve({ blob, sizeBytes: blob.size })
        } catch (error) { reject(error) }
      }
      signal?.addEventListener('abort', abort, { once: true })
      stopSignal?.addEventListener('abort', stop, { once: true })
      try {
        signal?.throwIfAborted()
        recorder.start()
        const start = performance.now(), durationMs = durationSec * 1000
        progressTimer = setInterval(() => report(Math.min(1, (performance.now() - start) / durationMs)), 100)
        endTimer = setTimeout(stop, durationMs)
        report(0)
        if (stopSignal?.aborted) stop()
      } catch (error) { fail(error) }
    })
  } finally {
    tracks.forEach(track => track.stop())
  }
}
