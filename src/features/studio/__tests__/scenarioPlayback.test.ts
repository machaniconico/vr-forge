import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { neutralInput } from '@/core/virtualInput'
import { startScenarioPlayback } from '../scenarioPlayback'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

it.each([15, 30, 60])('paces frames at %i Hz and stops on cleanup', async hz => {
  const publish = vi.fn(async () => {})
  const stop = startScenarioPlayback('wave', hz, publish, vi.fn())
  await vi.advanceTimersByTimeAsync(999)
  expect(publish).toHaveBeenCalledTimes(hz)
  await stop()
  await vi.advanceTimersByTimeAsync(1000)
  expect(publish).toHaveBeenCalledTimes(hz + 1)
  expect(publish).toHaveBeenLastCalledWith(neutralInput())
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['resolve', 'reject'])('publishes neutral once after an in-flight send can %s on cleanup', async outcome => {
  let settle!: () => void
  const publish = vi.fn(async () => {}).mockImplementationOnce(() => new Promise<void>((resolve, reject) => {
    settle = outcome === 'resolve' ? resolve : () => reject(Error('UDP'))
  }))
  const onError = vi.fn()
  const stop = startScenarioPlayback('orbit360', 60, publish, onError)
  await vi.advanceTimersByTimeAsync(500)
  expect(publish).toHaveBeenCalledTimes(1)
  expect(publish).not.toHaveBeenLastCalledWith(neutralInput())
  const stopped = stop()
  expect(stop()).toBe(stopped)
  await vi.advanceTimersByTimeAsync(500)
  expect(publish).toHaveBeenCalledTimes(1)
  settle()
  await stopped
  await vi.advanceTimersByTimeAsync(500)
  expect(onError).not.toHaveBeenCalled()
  expect(publish).toHaveBeenCalledTimes(2)
  expect(publish).toHaveBeenLastCalledWith(neutralInput())
  expect(vi.getTimerCount()).toBe(0)
})

it.each([false, true])('stops after a UDP failure and attempts neutral once (neutral fails: %s)', async neutralFails => {
  const error = Error('UDP')
  const onError = vi.fn()
  const publish = vi.fn(async () => {
    if (neutralFails) throw Error('neutral UDP')
  }).mockRejectedValueOnce(error)
  const stop = startScenarioPlayback('orbit360', 30, publish, onError)
  await vi.advanceTimersByTimeAsync(500)
  expect(publish).toHaveBeenCalledTimes(2)
  expect(publish).toHaveBeenLastCalledWith(neutralInput())
  await stop()
  expect(onError).toHaveBeenCalledExactlyOnceWith(error)
  expect(publish).toHaveBeenCalledTimes(2)
  expect(vi.getTimerCount()).toBe(0)
})
