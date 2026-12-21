import { expect, it } from 'vitest'
import { shaderPresets, parseGlslErrors } from '../shaderPresets'

it('provides five complete GLSL programs with editable uniforms', () => {
  expect(shaderPresets.map(p => p.id)).toEqual(['stereo-uv', 'foveated', 'vignette', 'chromatic', 'rim-overdraw'])
  for (const preset of shaderPresets) {
    expect(preset.description).toBeTruthy()
    for (const source of [preset.vertex, preset.fragment]) expect(source).toContain('void main()')
    for (const name of ['uTime', 'uIntensity', 'uRadius'] as const) {
      expect(Number.isFinite(preset.uniforms[name])).toBe(true)
      expect(preset.fragment).toContain('uniform float ' + name)
    }
  }
})

it('recognizes ANGLE, Mesa and parenthesized lines', () => {
  expect(parseGlslErrors('ERROR: 0:1: syntax\r\n0:22(4): error: bad\n0(9) : error C0000')).toEqual([
    { line: 1, message: 'syntax' }, { line: 22, message: 'error: bad' }, { line: 9, message: 'error C0000' },
  ])
})

it.each(['', 'WARNING: 0:4: unused', '0:0: unknown', 'ERROR: 1:-1: bad', '0:9999999999999999999: invalid'])(
  'ignores non-actionable lines %s', log => expect(parseGlslErrors(log)).toEqual([]))
