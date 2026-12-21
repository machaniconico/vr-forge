import { evaluateScenario, neutralInput, type ScenarioId, type VirtualInputState } from '@/core/virtualInput'

// Anchor playback to elapsed time. If UDP is slow, skip missed frames instead of queuing sends.
export function startScenarioPlayback(
  scenario: ScenarioId,
  hz: number,
  publish: (frame: VirtualInputState) => Promise<void>,
  onError: (error: unknown) => void,
) {
  const start = performance.now()
  const period = 1000 / hz
  let inFlight: Promise<void>
  let stopping: Promise<void> | undefined
  let failed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let nextFrame = 0

  async function tick() {
    try {
      await publish(evaluateScenario(scenario, (performance.now() - start) / 1000))
    } catch (error) {
      if (!stopping) {
        failed = true
        void stop()
        onError(error)
      }
      return
    }
    if (stopping) return
    const elapsed = performance.now() - start
    nextFrame = Math.max(nextFrame + 1, Math.floor(elapsed / period) + 1)
    timer = setTimeout(() => { inFlight = tick() }, Math.ceil(nextFrame * period - elapsed))
  }

  async function publishNeutral() {
    await inFlight
    try {
      await publish(neutralInput())
    } catch (error) {
      if (!failed) onError(error)
    }
  }

  function stop() {
    if (!stopping) {
      clearTimeout(timer)
      stopping = publishNeutral()
    }
    return stopping
  }

  inFlight = tick()
  return stop
}
