import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  MAX_REVIEW_SNAPSHOT_BYTES,
  REVIEW_SNAPSHOT_SCHEMA_VERSION,
  SAMPLE_REVIEW_SNAPSHOT_PAIR,
  buildSnapshotDiffMarkdown,
  buildTeamReviewSnapshot,
  diffTeamReviewSnapshots,
  parseTeamReviewSnapshot,
  type ReviewSnapshotReadinessInput,
  type TeamReviewSnapshot,
} from '../reviewSnapshotDiff'
import type {
  ArtifactEvidenceCoverage,
  EvidenceCheckItem,
  EvidenceCoverageSummary,
  EvidenceCriterionKey,
} from '../evidenceCoverage'
import { calculateReadiness } from '../readiness'
import { SnapshotDiffPanel } from '@/features/dashboard/SnapshotDiffPanel'

const CRITERIA: EvidenceCriterionKey[] = [
  'metrics',
  'snapshots',
  'selfMadeScope',
  'reproduction',
  'star',
  'interview',
]

const deepLink = { targetTab: 'portfolio' as const, presetParams: {} }

function checkItem(key: EvidenceCriterionKey, complete: boolean): EvidenceCheckItem {
  return { key, label: key, complete, detail: '', deepLink }
}

function artifactCoverage(
  artifactId: string,
  title: string,
  missing: EvidenceCriterionKey[] = [],
): ArtifactEvidenceCoverage {
  const totalCount = CRITERIA.length
  const completedCount = totalCount - missing.length
  return {
    artifactId,
    title,
    category: 'XR',
    completedCount,
    totalCount,
    coveragePercent: Math.round((completedCount / totalCount) * 100),
    ready: missing.length === 0,
    checks: CRITERIA.map((key) => checkItem(key, !missing.includes(key))),
    bestMockScore: null,
    preflightWarningCount: 0,
  }
}

function coverageSummary(items: ArtifactEvidenceCoverage[] = []): EvidenceCoverageSummary {
  return {
    totalArtifacts: items.length,
    readyArtifacts: items.filter((item) => item.ready).length,
    averageCoverage: items.length
      ? Math.round(items.reduce((total, item) => total + item.coveragePercent, 0) / items.length)
      : 0,
    items,
    topMissing: null,
  }
}

function readinessInput(
  overrides: Partial<ReviewSnapshotReadinessInput> = {},
): ReviewSnapshotReadinessInput {
  return {
    score: 70.4,
    checklist: [
      { key: 'profile', complete: true },
      { id: 'code', complete: false },
      { id: 'benchmark', complete: true },
    ],
    skills: [
      { trackId: 'optics', label: '光学', score: 60.6 },
      { trackId: 'spatial', label: '空間数学', score: 55.2 },
    ],
    ...overrides,
  }
}

const fixedExportedAt = '2026-01-01T00:00:00.000Z'

function validSnapshot(): TeamReviewSnapshot {
  return buildTeamReviewSnapshot({
    label: '  テストスナップショット  ',
    exportedAt: fixedExportedAt,
    readiness: readinessInput(),
    coverage: coverageSummary([
      artifactCoverage('a1', '作品 1', ['star', 'interview']),
      artifactCoverage('a2', '作品 2', []),
    ]),
  })
}

function snapshot(overrides: Partial<TeamReviewSnapshot> = {}): TeamReviewSnapshot {
  return {
    schemaVersion: 1,
    exportedAt: fixedExportedAt,
    label: 'テスト',
    readinessScore: 60,
    checklistDone: 3,
    checklistTotal: 5,
    averageCoverage: 50,
    readyArtifacts: 1,
    totalArtifacts: 2,
    skills: [
      { trackId: 'optics', label: '光学', score: 60 },
      { trackId: 'spatial', label: '空間数学', score: 50 },
    ],
    artifacts: [
      {
        artifactId: 'a1',
        title: '作品 1',
        completedCount: 3,
        totalCount: 6,
        coveragePercent: 50,
        missingKeys: ['star', 'interview'],
      },
    ],
    ...overrides,
  }
}

describe('buildTeamReviewSnapshot', () => {
  it('normalizes the label, rounds numbers and extracts missing keys', () => {
    const built = buildTeamReviewSnapshot({
      label: '  チームレビュー  ',
      exportedAt: fixedExportedAt,
      readiness: readinessInput(),
      coverage: coverageSummary([
        artifactCoverage('a1', '作品 1', ['star', 'interview']),
        artifactCoverage('a2', '作品 2', []),
      ]),
    })

    expect(REVIEW_SNAPSHOT_SCHEMA_VERSION).toBe(1)
    expect(built).toEqual({
      schemaVersion: 1,
      exportedAt: fixedExportedAt,
      label: 'チームレビュー',
      readinessScore: 70,
      checklistDone: 2,
      checklistTotal: 3,
      averageCoverage: 84,
      readyArtifacts: 1,
      totalArtifacts: 2,
      skills: [
        { trackId: 'optics', label: '光学', score: 61 },
        { trackId: 'spatial', label: '空間数学', score: 55 },
      ],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 4,
          totalCount: 6,
          coveragePercent: 67,
          missingKeys: ['star', 'interview'],
        },
        {
          artifactId: 'a2',
          title: '作品 2',
          completedCount: 6,
          totalCount: 6,
          coveragePercent: 100,
          missingKeys: [],
        },
      ],
    })
  })

  it('uses the default label for blank values and caps labels at 80 characters', () => {
    const blank = buildTeamReviewSnapshot({
      label: '   ',
      exportedAt: fixedExportedAt,
      readiness: readinessInput(),
      coverage: coverageSummary(),
    })
    expect(blank.label).toBe('現在のワークスペース')

    const long = buildTeamReviewSnapshot({
      label: 'あ'.repeat(120),
      exportedAt: fixedExportedAt,
      readiness: readinessInput(),
      coverage: coverageSummary(),
    })
    expect(Array.from(long.label)).toHaveLength(80)

    const fallback = buildTeamReviewSnapshot({
      readiness: readinessInput({ score: Number.NaN }),
      coverage: coverageSummary(),
    })
    expect(fallback.readinessScore).toBe(0)
    expect(fallback.exportedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })
})

describe('parseTeamReviewSnapshot', () => {
  it('parses a valid snapshot round trip', () => {
    const built = validSnapshot()
    expect(parseTeamReviewSnapshot(JSON.stringify(built))).toEqual(built)
    expect(parseTeamReviewSnapshot(JSON.stringify(SAMPLE_REVIEW_SNAPSHOT_PAIR.baseline)))
      .toEqual(SAMPLE_REVIEW_SNAPSHOT_PAIR.baseline)
  })

  it('rejects empty input and corrupt JSON', () => {
    expect(() => parseTeamReviewSnapshot('')).toThrow(/空/)
    expect(() => parseTeamReviewSnapshot('   ')).toThrow(/空/)
    expect(() => parseTeamReviewSnapshot('{')).toThrow(/JSON/)
  })

  it('rejects wrong schema versions and non-object roots', () => {
    const valid = validSnapshot()
    expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, schemaVersion: 2 })))
      .toThrow(/schemaVersion/)
    expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, schemaVersion: '1' })))
      .toThrow(/schemaVersion/)
    expect(() => parseTeamReviewSnapshot('[]')).toThrow(/ルート/)
    expect(() => parseTeamReviewSnapshot('null')).toThrow(/ルート/)
  })

  it('rejects missing, non-finite or non-number numeric fields', () => {
    const valid = validSnapshot()
    for (const field of [
      'readinessScore',
      'checklistDone',
      'checklistTotal',
      'averageCoverage',
      'readyArtifacts',
      'totalArtifacts',
    ] as const) {
      const missing: Record<string, unknown> = { ...valid }
      delete missing[field]
      expect(() => parseTeamReviewSnapshot(JSON.stringify(missing))).toThrow(/数値項目/)
      expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, [field]: '10' })))
        .toThrow(/数値項目/)
      expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, [field]: Number.NaN })))
        .toThrow(/数値項目/)
      expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, [field]: Number.POSITIVE_INFINITY })))
        .toThrow(/数値項目/)
    }
  })

  it('rejects missing arrays and invalid element shapes', () => {
    const valid = validSnapshot()
    const { skills: _skills, ...withoutSkills } = valid
    const { artifacts: _artifacts, ...withoutArtifacts } = valid
    expect(() => parseTeamReviewSnapshot(JSON.stringify(withoutSkills))).toThrow(/skills/)
    expect(() => parseTeamReviewSnapshot(JSON.stringify(withoutArtifacts))).toThrow(/artifacts/)
    expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, skills: {} }))).toThrow(/skills/)
    expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, artifacts: 'none' }))).toThrow(/artifacts/)
    expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, skills: [null] })))
      .toThrow(/skills\[0\]/)
    expect(() =>
      parseTeamReviewSnapshot(
        JSON.stringify({ ...valid, skills: [{ trackId: '', label: '光学', score: 10 }] }),
      ),
    ).toThrow(/trackId/)
    expect(() =>
      parseTeamReviewSnapshot(
        JSON.stringify({
          ...valid,
          artifacts: [{ ...valid.artifacts[0], missingKeys: 'star' }],
        }),
      ),
    ).toThrow(/missingKeys/)
    expect(() =>
      parseTeamReviewSnapshot(
        JSON.stringify({
          ...valid,
          artifacts: [{ ...valid.artifacts[0], missingKeys: [1] }],
        }),
      ),
    ).toThrow(/missingKeys/)
  })

  it('rejects duplicate skill trackIds and artifact artifactIds', () => {
    const valid = validSnapshot()
    const duplicatedSkill = valid.skills[0]
    expect(() =>
      parseTeamReviewSnapshot(
        JSON.stringify({ ...valid, skills: [duplicatedSkill, { ...duplicatedSkill }] }),
      ),
    ).toThrow(/重複.*trackId/)

    const duplicatedArtifact = valid.artifacts[0]
    expect(() =>
      parseTeamReviewSnapshot(
        JSON.stringify({ ...valid, artifacts: [duplicatedArtifact, { ...duplicatedArtifact }] }),
      ),
    ).toThrow(/重複.*artifactId/)
  })

  it('rejects percentage values outside 0 to 100 including extreme magnitudes', () => {
    const valid = validSnapshot()
    for (const value of [-1e308, 1e308, -1, 101]) {
      for (const field of ['readinessScore', 'averageCoverage']) {
        expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, [field]: value })))
          .toThrow(/数値項目/)
      }
      expect(() =>
        parseTeamReviewSnapshot(
          JSON.stringify({
            ...valid,
            skills: [{ ...valid.skills[0], score: value }],
          }),
        ),
      ).toThrow(/数値項目/)
      expect(() =>
        parseTeamReviewSnapshot(
          JSON.stringify({
            ...valid,
            artifacts: [{ ...valid.artifacts[0], coveragePercent: value }],
          }),
        ),
      ).toThrow(/数値項目/)
    }
  })

  it('rejects count values outside 0 to 1000000 or non-integer counts', () => {
    const valid = validSnapshot()
    for (const value of [-1e308, 1e308, -1, 1_000_001, 2.5]) {
      for (const field of ['checklistDone', 'checklistTotal', 'readyArtifacts', 'totalArtifacts']) {
        expect(() => parseTeamReviewSnapshot(JSON.stringify({ ...valid, [field]: value })))
          .toThrow(/数値項目/)
      }
      expect(() =>
        parseTeamReviewSnapshot(
          JSON.stringify({
            ...valid,
            artifacts: [{ ...valid.artifacts[0], completedCount: value }],
          }),
        ),
      ).toThrow(/数値項目/)
      expect(() =>
        parseTeamReviewSnapshot(
          JSON.stringify({
            ...valid,
            artifacts: [{ ...valid.artifacts[0], totalCount: value }],
          }),
        ),
      ).toThrow(/数値項目/)
    }
  })

  it('rejects a completed checklist count above the checklist total', () => {
    const invalid = snapshot({ checklistDone: 6, checklistTotal: 5 })
    expect(() => parseTeamReviewSnapshot(JSON.stringify(invalid)))
      .toThrow(/checklistDone.*checklistTotal.*超える/)
  })

  it('rejects a ready artifact count above the artifact total', () => {
    const invalid = snapshot({ readyArtifacts: 3, totalArtifacts: 2 })
    expect(() => parseTeamReviewSnapshot(JSON.stringify(invalid)))
      .toThrow(/readyArtifacts.*totalArtifacts.*超える/)
  })

  it('rejects an artifact completed count above its total', () => {
    const valid = validSnapshot()
    const invalid = {
      ...valid,
      artifacts: [valid.artifacts[0], { ...valid.artifacts[1], completedCount: 7, totalCount: 6 }],
    }
    expect(() => parseTeamReviewSnapshot(JSON.stringify(invalid)))
      .toThrow(/artifacts\[1\]\.completedCount.*artifacts\[1\]\.totalCount.*超える/)
  })

  it('rejects oversized payloads', () => {
    const valid = validSnapshot()
    const oversized = JSON.stringify({ ...valid, label: 'x'.repeat(MAX_REVIEW_SNAPSHOT_BYTES) })
    expect(() => parseTeamReviewSnapshot(oversized)).toThrow(/2 MiB/)
  })
})

describe('diffTeamReviewSnapshots', () => {
  it('classifies an improved snapshot', () => {
    const baseline = snapshot()
    const target = snapshot({
      readinessScore: 75,
      checklistDone: 4,
      averageCoverage: 67,
      readyArtifacts: 2,
      skills: [
        { trackId: 'optics', label: '光学', score: 70 },
        { trackId: 'spatial', label: '空間数学', score: 55 },
      ],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 5,
          totalCount: 6,
          coveragePercent: 83,
          missingKeys: ['interview'],
        },
      ],
    })

    const diff = diffTeamReviewSnapshots(baseline, target)
    expect(diff.readinessDelta).toBe(15)
    expect(diff.checklistDoneDelta).toBe(1)
    expect(diff.averageCoverageDelta).toBe(17)
    expect(diff.readyArtifactsDelta).toBe(1)
    expect(diff.skillDiffs.map((row) => row.status)).toEqual(['improved', 'improved'])
    expect(diff.skillDiffs[0]).toMatchObject({ before: 60, after: 70, delta: 10 })
    expect(diff.artifactDiffs[0]).toMatchObject({
      artifactId: 'a1',
      beforePercent: 50,
      afterPercent: 83,
      deltaPercent: 33,
      resolvedKeys: ['star'],
      newlyMissingKeys: [],
      status: 'improved',
    })
    expect(diff.improvedCount).toBe(3)
    expect(diff.regressedCount).toBe(0)
    expect(diff.overallTrend).toBe('improved')
  })

  it('classifies a regressed snapshot', () => {
    const baseline = snapshot()
    const target = snapshot({
      readinessScore: 45,
      checklistDone: 2,
      averageCoverage: 33,
      readyArtifacts: 0,
      skills: [
        { trackId: 'optics', label: '光学', score: 50 },
        { trackId: 'spatial', label: '空間数学', score: 45 },
      ],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 2,
          totalCount: 6,
          coveragePercent: 33,
          missingKeys: ['star', 'interview', 'reproduction'],
        },
      ],
    })

    const diff = diffTeamReviewSnapshots(baseline, target)
    expect(diff.readinessDelta).toBe(-15)
    expect(diff.averageCoverageDelta).toBe(-17)
    expect(diff.skillDiffs.every((row) => row.status === 'regressed')).toBe(true)
    expect(diff.artifactDiffs[0]).toMatchObject({
      resolvedKeys: [],
      newlyMissingKeys: ['reproduction'],
      status: 'regressed',
    })
    expect(diff.improvedCount).toBe(0)
    expect(diff.regressedCount).toBe(3)
    expect(diff.overallTrend).toBe('regressed')
  })

  it('classifies mixed and unchanged snapshots', () => {
    const baseline = snapshot()
    const mixed = diffTeamReviewSnapshots(
      baseline,
      snapshot({
        skills: [
          { trackId: 'optics', label: '光学', score: 70 },
          { trackId: 'spatial', label: '空間数学', score: 40 },
        ],
      }),
    )
    expect(mixed.overallTrend).toBe('mixed')
    expect(mixed.improvedCount).toBe(1)
    expect(mixed.regressedCount).toBe(1)

    const unchanged = diffTeamReviewSnapshots(baseline, snapshot())
    expect(unchanged.overallTrend).toBe('unchanged')
    expect(unchanged.improvedCount).toBe(0)
    expect(unchanged.regressedCount).toBe(0)
    expect(unchanged.skillDiffs.every((row) => row.status === 'unchanged')).toBe(true)
    expect(unchanged.artifactDiffs.every((row) => row.status === 'unchanged')).toBe(true)
  })

  it('handles added and removed skills and artifacts', () => {
    const baseline = snapshot({
      skills: [
        { trackId: 'optics', label: '光学', score: 60 },
        { trackId: 'spatial', label: '空間数学', score: 50 },
      ],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 3,
          totalCount: 6,
          coveragePercent: 50,
          missingKeys: ['star'],
        },
        {
          artifactId: 'a2',
          title: '作品 2',
          completedCount: 2,
          totalCount: 6,
          coveragePercent: 33,
          missingKeys: ['interview'],
        },
      ],
    })
    const target = snapshot({
      skills: [
        { trackId: 'optics', label: '光学', score: 60 },
        { trackId: 'career', label: '就職実践', score: 70 },
      ],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 3,
          totalCount: 6,
          coveragePercent: 50,
          missingKeys: ['star'],
        },
        {
          artifactId: 'a3',
          title: '作品 3',
          completedCount: 4,
          totalCount: 6,
          coveragePercent: 67,
          missingKeys: ['star', 'interview'],
        },
      ],
    })

    const diff = diffTeamReviewSnapshots(baseline, target)
    expect(diff.skillDiffs.map((row) => [row.trackId, row.status])).toEqual([
      ['optics', 'unchanged'],
      ['spatial', 'removed'],
      ['career', 'added'],
    ])
    expect(diff.skillDiffs[1]).toMatchObject({ before: 50, after: null, delta: null })
    expect(diff.skillDiffs[2]).toMatchObject({ before: null, after: 70, delta: null })
    expect(diff.artifactDiffs.map((row) => [row.artifactId, row.status])).toEqual([
      ['a1', 'unchanged'],
      ['a2', 'removed'],
      ['a3', 'added'],
    ])
    expect(diff.artifactDiffs[1]).toMatchObject({
      beforePercent: 33,
      afterPercent: null,
      deltaPercent: null,
      resolvedKeys: [],
      newlyMissingKeys: [],
    })
    expect(diff.artifactDiffs[2]).toMatchObject({
      beforePercent: null,
      afterPercent: 67,
      deltaPercent: null,
      resolvedKeys: [],
      newlyMissingKeys: [],
    })
  })

  it('factors top-level readiness and coverage deltas into the overall trend', () => {
    const baseline = snapshot()
    const improved = diffTeamReviewSnapshots(baseline, snapshot({ readinessScore: 70 }))
    expect(improved.improvedCount).toBe(0)
    expect(improved.regressedCount).toBe(0)
    expect(improved.overallTrend).toBe('improved')

    const regressed = diffTeamReviewSnapshots(baseline, snapshot({ averageCoverage: 40 }))
    expect(regressed.overallTrend).toBe('regressed')

    const mixed = diffTeamReviewSnapshots(
      baseline,
      snapshot({ readinessScore: 70, averageCoverage: 40 }),
    )
    expect(mixed.overallTrend).toBe('mixed')
  })

  it('factors checklist and ready artifact deltas into the overall trend', () => {
    const improved = diffTeamReviewSnapshots(
      snapshot({ checklistDone: 2 }),
      snapshot({ checklistDone: 3 }),
    )
    expect(improved.checklistDoneDelta).toBe(1)
    expect(improved.overallTrend).toBe('improved')

    const regressed = diffTeamReviewSnapshots(
      snapshot({ checklistDone: 3 }),
      snapshot({ checklistDone: 2 }),
    )
    expect(regressed.checklistDoneDelta).toBe(-1)
    expect(regressed.overallTrend).toBe('regressed')

    const readyImproved = diffTeamReviewSnapshots(
      snapshot({ readyArtifacts: 1 }),
      snapshot({ readyArtifacts: 2 }),
    )
    expect(readyImproved.readyArtifactsDelta).toBe(1)
    expect(readyImproved.overallTrend).toBe('improved')

    const mixed = diffTeamReviewSnapshots(
      snapshot({ checklistDone: 2, readyArtifacts: 2 }),
      snapshot({ checklistDone: 3, readyArtifacts: 1 }),
    )
    expect(mixed.overallTrend).toBe('mixed')
  })

  it('clamps checklist and ready artifact counts to each snapshot total', () => {
    const complete = snapshot({ checklistDone: 5, readyArtifacts: 2 })
    const overflow = snapshot({ checklistDone: 6, readyArtifacts: 3 })

    for (const diff of [
      diffTeamReviewSnapshots(complete, overflow),
      diffTeamReviewSnapshots(overflow, complete),
    ]) {
      expect(diff).toMatchObject({
        checklistDoneDelta: 0,
        readyArtifactsDelta: 0,
        overallTrend: 'unchanged',
      })
    }
  })

  it('deduplicates repeated IDs consistently so self comparison is always unchanged', () => {
    const duplicated = snapshot({
      skills: [
        { trackId: 'optics', label: '光学', score: 60 },
        { trackId: 'optics', label: '光学', score: 90 },
        { trackId: 'spatial', label: '空間数学', score: 50 },
      ],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 3,
          totalCount: 6,
          coveragePercent: 50,
          missingKeys: ['star'],
        },
        {
          artifactId: 'a1',
          title: '作品 1 (重複)',
          completedCount: 5,
          totalCount: 6,
          coveragePercent: 83,
          missingKeys: [],
        },
      ],
    })

    const diff = diffTeamReviewSnapshots(duplicated, duplicated)
    expect(diff.readinessDelta).toBe(0)
    expect(diff.checklistDoneDelta).toBe(0)
    expect(diff.averageCoverageDelta).toBe(0)
    expect(diff.readyArtifactsDelta).toBe(0)
    expect(diff.skillDiffs.map((row) => [row.trackId, row.status])).toEqual([
      ['optics', 'unchanged'],
      ['spatial', 'unchanged'],
    ])
    expect(diff.skillDiffs[0]).toMatchObject({ before: 60, after: 60, delta: 0 })
    expect(diff.artifactDiffs.map((row) => [row.artifactId, row.status])).toEqual([
      ['a1', 'unchanged'],
    ])
    expect(diff.artifactDiffs[0]).toMatchObject({
      beforePercent: 50,
      afterPercent: 50,
      deltaPercent: 0,
    })
    expect(diff.overallTrend).toBe('unchanged')
  })

  it('keeps deltas finite even when called directly with extreme numbers', () => {
    const baseline = snapshot({
      readinessScore: -1e308,
      averageCoverage: -1e308,
      checklistDone: -1e308,
      readyArtifacts: -1e308,
      skills: [{ trackId: 'optics', label: '光学', score: -1e308 }],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: -1e308,
          totalCount: 1,
          coveragePercent: -1e308,
          missingKeys: [],
        },
      ],
    })
    const target = snapshot({
      readinessScore: 1e308,
      averageCoverage: 1e308,
      checklistDone: 1e308,
      readyArtifacts: 1e308,
      skills: [{ trackId: 'optics', label: '光学', score: 1e308 }],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品 1',
          completedCount: 1e308,
          totalCount: 1,
          coveragePercent: 1e308,
          missingKeys: [],
        },
      ],
    })

    const diff = diffTeamReviewSnapshots(baseline, target)
    for (const value of [
      diff.readinessDelta,
      diff.checklistDoneDelta,
      diff.averageCoverageDelta,
      diff.readyArtifactsDelta,
      diff.skillDiffs[0].before,
      diff.skillDiffs[0].after,
      diff.skillDiffs[0].delta,
      diff.artifactDiffs[0].beforePercent,
      diff.artifactDiffs[0].afterPercent,
      diff.artifactDiffs[0].deltaPercent,
    ]) {
      expect(Number.isFinite(value)).toBe(true)
    }
  })
})

describe('buildSnapshotDiffMarkdown', () => {
  it('escapes pipes and newlines in table cells and includes all sections', () => {
    const baseline = snapshot({
      label: 'Baseline|Line\nBreak',
      skills: [{ trackId: 'optics', label: '光学|A\nB', score: 60 }],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品|A\nB',
          completedCount: 3,
          totalCount: 6,
          coveragePercent: 50,
          missingKeys: ['star|key\nnext'],
        },
      ],
    })
    const target = snapshot({
      label: 'Target',
      skills: [{ trackId: 'optics', label: '光学|A\nB', score: 70 }],
      artifacts: [
        {
          artifactId: 'a1',
          title: '作品|A\nB',
          completedCount: 4,
          totalCount: 6,
          coveragePercent: 67,
          missingKeys: [],
        },
      ],
    })
    const diff = diffTeamReviewSnapshots(baseline, target)
    const markdown = buildSnapshotDiffMarkdown(baseline, target, diff)

    expect(markdown).toContain('# レビュースナップショット比較レポート')
    expect(markdown).toContain('## サマリー')
    expect(markdown).toContain('## スキル差分')
    expect(markdown).toContain('## 作品カバレッジ差分')
    expect(markdown).toContain('Baseline\\|Line Break')
    expect(markdown).toContain('光学\\|A B')
    expect(markdown).toContain('作品\\|A B')
    expect(markdown).toContain('star\\|key next')
    expect(markdown).not.toContain('Baseline|Line')
    expect(markdown).not.toMatch(/[\u2014\u2015]/)
  })

  it('builds a readable report for the sample pair', () => {
    const { baseline, target } = SAMPLE_REVIEW_SNAPSHOT_PAIR
    const diff = diffTeamReviewSnapshots(baseline, target)
    const markdown = buildSnapshotDiffMarkdown(baseline, target, diff)

    expect(diff.overallTrend).toBe('improved')
    expect(diff.improvedCount).toBeGreaterThan(0)
    expect(diff.regressedCount).toBe(0)
    expect(markdown).toContain(baseline.label)
    expect(markdown).toContain(target.label)
    expect(markdown).toContain('| 準備度スコア |')
  })
})

describe('SnapshotDiffPanel', () => {
  it('renders the compact initial state with snapshot export and comparison controls', () => {
    const readiness = calculateReadiness({
      completedLessonIds: [],
      quizAnswers: {},
      drillAnswers: {},
    })
    const html = renderToStaticMarkup(createElement(SnapshotDiffPanel, { readiness }))

    for (const text of [
      '共有用レビュースナップショット比較',
      'JSON コピー',
      '.json 保存',
      'Markdown コピー',
      '.md 保存',
      'サンプル比較を読込',
      '現在値と比較',
      'ベースライン未読込',
      'ベースラインを読み込むと差分を表示します',
    ]) {
      expect(html).toContain(text)
    }
    expect(html).toContain('type="file"')
    expect(html).toContain('accept=".json"')
    expect(html).toContain('disabled=""')
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(html).not.toMatch(/[\u2014\u2015]/)
  })
})
