import { beforeEach, describe, expect, it, vi } from 'vitest'
import { selectExportArtifacts, type PortfolioInput } from '../../../core/portfolioBuilder'
import { SAMPLE_ARTIFACT } from '../../../data/samplePortfolio'
import { exportPortfolioBundle, exportTextFile } from '../../../lib/tauriBridge'
import { exportPortfolio } from '../exportPortfolio'

vi.mock('@/lib/tauriBridge', () => ({
  exportPortfolioBundle: vi.fn().mockResolvedValue('out'),
  exportTextFile: vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue('out'),
}))

const profile = { name: 'n', targetRole: '', focus: '', bio: '', githubUrl: '', xUrl: '', zennUrl: '', setupSteps: '', knownLimitations: '' }
const own = { ...SAMPLE_ARTIFACT, id: 'own', isSample: false }
const input = (selection: Record<string, boolean>): PortfolioInput => ({
  profile,
  artifacts: selectExportArtifacts([own], selection),
})

beforeEach(() => vi.mocked(exportPortfolioBundle).mockClear())

describe('portfolio export', () => {
  it('rejects a retry after every work was unchecked', async () => {
    await expect(exportPortfolio(0, input({}))).rejects.toThrow('disk')
    vi.mocked(exportTextFile).mockClear()
    for (const format of [0, 1, 2]) {
      await expect(exportPortfolio(format, input({ own: false }))).rejects.toThrow('1 件以上')
    }
    expect(exportTextFile).not.toHaveBeenCalled()
    expect(exportPortfolioBundle).not.toHaveBeenCalled()
  })

  it('writes each format when at least one work is selected', async () => {
    vi.mocked(exportTextFile).mockClear()
    for (const format of [0, 1, 2]) await expect(exportPortfolio(format, input({}))).resolves.toBe('out')
    expect(vi.mocked(exportTextFile).mock.calls.map(([name]) => name)).toEqual(['index.html', 'STAR.md'])
    expect(exportPortfolioBundle).toHaveBeenCalledOnce()
  })
})
