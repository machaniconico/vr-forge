import { describe, expect, it } from 'vitest'
import { SAMPLE_ARTIFACT } from '../../data/samplePortfolio'
import { isExportIncluded, selectExportArtifacts } from '../portfolioBuilder'

describe('export selection with prototype-named ids', () => {
  it.each(['constructor', 'toString', '__proto__', 'hasOwnProperty'])('keeps the unselected sample "%s" out', (id) => {
    const sample = { ...SAMPLE_ARTIFACT, id, isSample: true }
    expect(isExportIncluded(sample, {})).toBe(false)
    expect(selectExportArtifacts([sample], {})).toEqual([])
    expect(isExportIncluded({ ...sample, isSample: false }, {})).toBe(true)
    expect(isExportIncluded(sample, { [id]: true })).toBe(true)
  })
})
