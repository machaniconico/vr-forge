import { expect, it } from 'vitest'
import { PerspectiveCamera } from 'three'
import { group, corners } from './capture'
import { axesOf, read } from './scenes/types'
import { stereo } from './scenes/StereoFrustumScene'
import { coordinates } from './scenes/CoordQuaternionScene'
import { gpu } from './scenes/GpuProfilerScene'
import { locomotion } from './scenes/LocomotionVignetteScene'
import { HEADSETS } from '@/core/headsets'
import { vi } from 'vitest'

it('places each instrument in exactly one corner in DOM and PNG order', () => {
  const rows = ['title', 'frame', 'load', 'axes', 'time'].map((id) => read(id, id, 1))
  expect(corners.flatMap((corner) => group(rows, corner))).toEqual(rows)
  expect(group(rows, 'stack').map((r) => r.id)).toEqual(['frame', 'load'])
})
it('projects the camera orientation onto the axis indicator', () => {
  const camera = new PerspectiveCamera()
  expect(axesOf(camera)[0].x).toBe(18)
  camera.rotateY(Math.PI / 2)
  expect(axesOf(camera)[0].x).toBeCloseTo(0)
})
it('provides valid defaults and pauses both demos under reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  try {
    for (const scene of [stereo, coordinates, gpu, locomotion]) {
      const fields = scene.controls(HEADSETS[0])
      expect(new Set(fields.map((f) => f[0])).size).toBe(fields.length)
      for (const [key, , value, min, max] of fields) {
        if (key === 'auto') expect(value).toBe(false)
        if (typeof value === 'number') {
          expect(value).toBeGreaterThanOrEqual(min!)
          expect(value).toBeLessThanOrEqual(max!)
        }
      }
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
