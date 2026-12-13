import { expect, it } from 'vitest'
import { labFrameTiming } from './frameTiming'

it('advances the frame clock while recording a non-continuous scene', () => {
  const first = labFrameTiming(0, undefined, false, true)
  expect(first).toEqual({ keepRendering: true, ms: undefined, dt: 1 / 60, last: 0 })

  const next = labFrameTiming(32, first.last, false, true)
  expect(next).toEqual({ keepRendering: true, ms: 32, dt: 0.032, last: 32 })
  expect(next).toEqual(labFrameTiming(32, first.last, true, false))

  const delayed = labFrameTiming(432, next.last, false, true)
  expect(delayed).toEqual({ keepRendering: true, ms: 400, dt: 0.15, last: 432 })

  const stopped = labFrameTiming(464, delayed.last, false, false)
  expect(stopped).toEqual({ keepRendering: false, ms: undefined, dt: 0, last: undefined })
  expect(labFrameTiming(1000, stopped.last, false, true).dt).toBe(1 / 60)
})
