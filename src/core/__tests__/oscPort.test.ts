import { describe, expect, it } from 'vitest'
import { parseListenPort } from '../oscPort'

describe('OSC listen port', () => {
  it.each(['', '   ', '0', '-1', '1023', '65536', '9001.5', 'abc', 'Infinity', '65535.000000000001', '1e4', '+9001', ' 9001', '９００１', '0x2329'])('rejects "%s"', (text) => {
    expect(parseListenPort(text)).toBeNull()
  })
  it('accepts both ends of the range', () => {
    expect(['1024', '9001', '65535'].map(parseListenPort)).toEqual([1024, 9001, 65535])
  })
  it('accepts integer numbers in range and rejects others', () => {
    expect(parseListenPort(9001)).toBe(9001)
    expect([1023, 65536, 9001.5, Number.NaN, Number.POSITIVE_INFINITY].map(parseListenPort)).toEqual([null, null, null, null, null])
  })
})
