import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceTab } from '../../data/curriculum'
import { WORKSPACE_STORAGE_KEY } from '../../lib/tauriBridge'

beforeEach(() => { vi.resetModules() })
afterEach(() => { vi.unstubAllGlobals() })

function mockStorage(initial: string | null) {
  let value = initial
  const storage = {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, data: string) => { value = data }),
  }
  vi.stubGlobal('localStorage', storage)
  return storage
}

it('replays edits made during initial loading without discarding earlier workspace data', async () => {
  const storage = mockStorage(JSON.stringify({
    profile: { name: '作者' }, artifacts: [], completedLessonIds: ['optics-1'], quizAnswers: { a: 1 }, activeTab: 'lab',
  }))
  const { useAppStore } = await import('../useAppStore')
  expect(useAppStore.getState().artifacts[0].isSample).toBe(true)
  const loading = useAppStore.getState().loadPersistence()
  useAppStore.getState().setProfile({ targetRole: 'XR' })
  useAppStore.getState().setLessonCompleted('optics-2')
  useAppStore.getState().answerQuiz('b', 2)
  const tab: WorkspaceTab = 'studio'
  useAppStore.getState().openDeepLink({ targetTab: tab, presetParams: { generatorId: 'unity-xri' } })
  await loading
  const state = useAppStore.getState()
  expect(state).toMatchObject({
    persistenceStatus: 'ready', artifacts: [], activeTab: 'studio',
    profile: { name: '作者', targetRole: 'XR', bio: '' },
    completedLessonIds: ['optics-1', 'optics-2'], quizAnswers: { a: 1, b: 2 },
  })
  const [key, serialized] = storage.setItem.mock.calls.at(-1)!
  expect(key).toBe(WORKSPACE_STORAGE_KEY)
  expect(JSON.parse(serialized).schemaVersion).toBe(2)
  expect(JSON.parse(serialized)).not.toHaveProperty('activeTab')
  expect(JSON.parse(serialized)).not.toHaveProperty('toastQueue')
})

it('keeps edits on quota failure and saves the latest state on retry', async () => {
  const storage = mockStorage(null)
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()
  expect(storage.setItem).not.toHaveBeenCalled()
  storage.setItem.mockImplementationOnce(() => { throw new DOMException('Full', 'QuotaExceededError') })
  useAppStore.getState().setDrillUserNote('test', '記録')
  await useAppStore.getState().savePersistence()
  expect(useAppStore.getState()).toMatchObject({
    persistenceStatus: 'error', drillUserNotes: { test: '記録' },
    toastQueue: [expect.objectContaining({ level: 'error', message: expect.stringContaining('PNG') })],
  })
  useAppStore.getState().setDrillUserNote('test', '更新')
  await useAppStore.getState().savePersistence()
  expect(useAppStore.getState().persistenceStatus).toBe('ready')
  expect(JSON.parse(storage.setItem.mock.calls.at(-1)![1]).drillUserNotes.test).toBe('更新')
})

it('leaves unreadable workspace data intact until a load retry succeeds', async () => {
  const storage = mockStorage('{broken')
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()
  useAppStore.getState().selectHeadset('valve-index')
  await useAppStore.getState().savePersistence()
  expect(storage.setItem).not.toHaveBeenCalled()
  expect(useAppStore.getState().persistenceStatus).toBe('error')
  storage.getItem.mockReturnValueOnce(JSON.stringify({ drillAnswers: { test: 1 } }))
  await useAppStore.getState().loadPersistence()
  expect(useAppStore.getState()).toMatchObject({ persistenceStatus: 'ready', drillAnswers: { test: 1 }, selectedHeadsetId: 'valve-index' })
})

it('repairs incomplete and mistyped workspace entries while preserving usable data', async () => {
  mockStorage(JSON.stringify({
    artifacts: [null, { id: 'work', title: 4, snapshotIds: ['s', false], beforeMetrics: { gpu: 8, bad: 'x' } }],
    snapshots: [{ id: 's', capturedAt: 'invalid', params: { ipdMm: 65, bad: [] } }, false],
    benchmarks: [{ id: 'b', afterMetrics: null }], profile: { name: '作者', targetRole: [] },
    customHeadset: { refreshRates: 'bad' }, aiConfig: { provider: 'bad', model: 9 },
    selectedHeadsetId: 'bad', quizAnswers: { q: 1, invalid: 'x' }, completedLessonIds: {},
  }))
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()
  const s = useAppStore.getState()
  expect(s).toMatchObject({
    persistenceStatus: 'ready', profile: { name: '作者', targetRole: '' },
    selectedHeadsetId: 'quest-3', customHeadset: { refreshRates: [] },
    aiConfig: { provider: 'LocalOpenAi', model: '' }, completedLessonIds: [],
    artifacts: [{ id: 'work', title: '無題', code: '', snapshotIds: ['s'], benchmarkIds: [], afterMetrics: {} }],
    snapshots: [{ id: 's', alt: '', width: 0 }], benchmarks: [{ id: 'b', beforeMetrics: {}, afterMetrics: {} }],
  })
  expect(s.artifacts[0].beforeMetrics).toEqual({ gpu: 8 })
  expect(s.snapshots[0].params).toEqual({ ipdMm: 65 })
  expect(s.quizAnswers).toEqual({ q: 1 })
  s.removeSnapshot('s')
  s.removeBenchmark('b')
  await s.savePersistence()
})

it('discards a poisoned replay and saves subsequent edits after a read retry', async () => {
  const storage = mockStorage('{broken')
  const { useAppStore } = await import('../useAppStore')
  const s = useAppStore.getState()
  await s.loadPersistence()
  let reads = 0
  s.setProfile({ get name() {
    if (++reads > 1) throw Error('failed replay')
    return 'temporary'
  } })
  s.setProfile({ targetRole: 'XR' })
  storage.getItem.mockReturnValueOnce(JSON.stringify({ profile: { name: 'saved' } }))
  await s.loadPersistence()
  expect(useAppStore.getState()).toMatchObject({
    persistenceStatus: 'ready', profile: { name: 'saved', targetRole: 'XR' }, toastQueue: [],
  })
  s.setProfile({ bio: 'updated' })
  await s.savePersistence()
  expect(reads).toBe(2)
  expect(JSON.parse(storage.setItem.mock.calls.at(-1)![1]).profile.bio).toBe('updated')
})

it('resets even unreadable storage and cancels delayed saves before reloading', async () => {
  const storage = mockStorage('{broken')
  const { useAppStore } = await import('../useAppStore')
  const s = useAppStore.getState()
  await s.loadPersistence()
  expect(useAppStore.getState().persistenceStatus).toBe('error')
  s.setProfile({ name: 'temporary' })
  await s.resetWorkspace()
  expect(JSON.parse(storage.setItem.mock.calls.at(-1)![1])).toMatchObject({
    profile: { name: '' }, artifacts: Array.from({ length: 4 }, () => ({ isSample: true })), snapshots: [], completedLessonIds: [],
  })
})

it('keeps studio drafts across workspace switches without persisting them', async () => {
  const storage = mockStorage(null)
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()
  useAppStore.getState().setActiveTab('studio')
  useAppStore.getState().setStudio({ oscGimmickPad: { avatarName: 'SessionOnlyPad', controls: [] }, tab: 1, generatorId: 'urp-vr-shader' })
  useAppStore.getState().setStudioDraft('ForgeStereo.shader', '// edited')
  useAppStore.getState().setActiveTab('dashboard')
  useAppStore.getState().setActiveTab('studio')
  expect(useAppStore.getState().studio).toMatchObject({
    oscGimmickPad: { avatarName: 'SessionOnlyPad' },
    tab: 1, generatorId: 'urp-vr-shader', drafts: { 'ForgeStereo.shader': '// edited' },
  })
  useAppStore.getState().setProfile({ name: '作者' })
  expect(useAppStore.getState().unsaved).toBe(true)
  await useAppStore.getState().savePersistence()
  expect(useAppStore.getState().unsaved).toBe(false)
  const saved = JSON.parse(storage.setItem.mock.calls.at(-1)![1])
  expect(JSON.stringify(saved)).not.toMatch(/oscGimmickPad|SessionOnlyPad/)
  for (const key of ['studio', 'exportSelection', 'recent', 'dailyAnswer', 'heroPaused', 'navSeq', 'unsaved']) {
    expect(saved).not.toHaveProperty(key)
  }
  useAppStore.getState().setStudioDraft('ForgeStereo.shader', null)
  expect(useAppStore.getState().studio.drafts).toEqual({})
})

it('applies studio deep links to the session and remounts on each link', async () => {
  mockStorage(null)
  const { useAppStore } = await import('../useAppStore')
  const before = useAppStore.getState().navSeq
  useAppStore.getState().openDeepLink({
    targetTab: 'studio', presetParams: { panel: 'code', generatorId: 'unity-xri', xriVariant: 'physics-hand' },
  })
  expect(useAppStore.getState().studio).toMatchObject({ tab: 1, generatorId: 'unity-xri', fileIndex: 1 })
  useAppStore.getState().openDeepLink({ targetTab: 'studio', presetParams: { panel: 'osc' } })
  expect(useAppStore.getState().studio.tab).toBe(0)
  expect(useAppStore.getState().navSeq).toBe(before + 2)
})

it('routes successive DevKit links and keeps the Studio session while inspecting devices', async () => {
  const { useAppStore } = await import('../useAppStore')
  const app = useAppStore.getState()
  for (const [targetTab, panel, tab] of [
    ['studio', 'vrchat-assets', 9],
    ['studio', 'xr-scenario', 8],
    ['studio', 'xr-ci', 7],
    ['studio', 'hand-tracking', 6],
    ['studio', 'sensory', 5],
    ['studio', 'action-map', 4],
    ['studio', 'scaffold', 2],
    ['studio', 'virtual-input', 3],
    ['devices', 'logcat', 3],
    ['devices', 'openxr', 3],
  ] as const) {
    const link = { targetTab, presetParams: { panel } }
    const previous = useAppStore.getState().navSeq
    app.openDeepLink(link)
    expect(useAppStore.getState()).toMatchObject({
      activeTab: targetTab, deepLinkPayload: link, navSeq: previous + 1, studio: { tab },
    })
    app.clearDeepLink()
    expect(useAppStore.getState().deepLinkPayload).toBeNull()
  }
})

it('does not mark the workspace unsaved for a no-op edit', async () => {
  mockStorage(null)
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()
  useAppStore.getState().selectHeadset(useAppStore.getState().selectedHeadsetId)
  useAppStore.getState().moveArtifact('missing', 1)
  expect(useAppStore.getState().unsaved).toBe(false)
})

it('persists project completion while keeping the cross-workspace return path and selected artifact session-only', async () => {
  const storage = mockStorage(JSON.stringify({ completedProjectIds: ['tile-fog'], drillAnswers: { 'profile-fragment': 1 } }))
  const { useAppStore } = await import('../useAppStore')
  const app = useAppStore.getState()
  const loading = app.loadPersistence()
  app.setProjectCompleted('stable-two-hand', true)
  await loading
  expect(useAppStore.getState().completedProjectIds).toEqual(['tile-fog', 'stable-two-hand'])
  app.setProjectCompleted('tile-fog', false)
  app.setActiveProject('stable-two-hand')
  app.rememberProjectArtifact('saved-work')
  app.setActiveProject('stable-two-hand')
  expect(useAppStore.getState().activeProjectArtifactId).toBe('saved-work')
  app.setActiveProject('readable-ui')
  expect(useAppStore.getState().activeProjectArtifactId).toBeNull()
  app.setActiveTab('academy')
  app.setAcademyPanel('projects')
  await app.savePersistence()
  const saved = JSON.parse(storage.setItem.mock.lastCall![1])
  expect(saved).toMatchObject({ completedProjectIds: ['stable-two-hand'], drillAnswers: { 'profile-fragment': 1 } })
  expect(saved).not.toHaveProperty('activeProjectId')
  expect(saved).not.toHaveProperty('activeProjectArtifactId')
  expect(saved).not.toHaveProperty('academyPanel')
})

it('keeps sample attachments when a saved snapshot or benchmark with the same ID is deleted', async () => {
  const { SAMPLE_ARTIFACT } = await import('@/data/samplePortfolio')
  const [snapshotId] = SAMPLE_ARTIFACT.snapshotIds
  const [benchmarkId] = SAMPLE_ARTIFACT.benchmarkIds
  const sample = { ...SAMPLE_ARTIFACT, reproduction: undefined }
  const own = { ...sample, id: 'own', isSample: false }
  mockStorage(JSON.stringify({ artifacts: [sample, own], snapshots: [{ id: snapshotId }], benchmarks: [{ id: benchmarkId }] }))
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()

  useAppStore.getState().removeSnapshot(snapshotId)
  useAppStore.getState().removeBenchmark(benchmarkId)
  const state = useAppStore.getState()
  expect(state.snapshots).toEqual([])
  expect(state.benchmarks).toEqual([])
  expect(state.artifacts[0]).toMatchObject({ snapshotIds: sample.snapshotIds, benchmarkIds: sample.benchmarkIds })
  expect(state.artifacts[1]).toMatchObject({ snapshotIds: [sample.snapshotIds[1]], benchmarkIds: [] })
  await state.savePersistence()
})

it('normalizes v1 and v2 without changing profile data', async () => {
  for (const schemaVersion of [1, 2]) {
    vi.resetModules()
    const storage = mockStorage(JSON.stringify({ schemaVersion, profile: { name: '作者' } }))
    const { useAppStore } = await import('../useAppStore')
    await useAppStore.getState().loadPersistence()
    expect(useAppStore.getState()).toMatchObject({ schemaVersion: 2, profile: { name: '作者' } })
    await useAppStore.getState().savePersistence()
    expect(JSON.parse(storage.setItem.mock.calls.at(-1)![1]).schemaVersion).toBe(2)
  }
})

it('blocks automatic writes for a newer workspace', async () => {
  const storage = mockStorage('{"schemaVersion":3}')
  const { useAppStore } = await import('../useAppStore')
  await useAppStore.getState().loadPersistence()
  await useAppStore.getState().savePersistence()
  expect(useAppStore.getState().persistenceStatus).toBe('error')
  expect(storage.setItem).not.toHaveBeenCalled()
})

it('shows a desktop recovery warning without saving it into the workspace', async () => {
  const warning = 'バックアップから復元しました。'
  const invoke = vi.fn().mockResolvedValueOnce({ data: { schemaVersion: 2, profile: { name: '復元' } }, warning })
  vi.stubGlobal('window', { location: { hash: '' } })
  vi.doMock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke }))
  try {
    const { useAppStore } = await import('../useAppStore')
    await useAppStore.getState().loadPersistence()
    expect(useAppStore.getState()).toMatchObject({
      persistenceStatus: 'ready', profile: { name: '復元' }, toastQueue: [{ message: warning }],
    })
    await useAppStore.getState().savePersistence()
    expect(invoke).toHaveBeenLastCalledWith('save_workspace_data', { data: expect.objectContaining({ schemaVersion: 2 }) })
    expect(invoke.mock.calls.at(-1)![1].data).not.toHaveProperty('warning')
  } finally {
    vi.doUnmock('@tauri-apps/api/core')
  }
})

it('sequences repeated Lab handoffs without saving preview buffers', async () => {
  const storage = mockStorage(null)
  const { useAppStore } = await import('../useAppStore')
  const app = useAppStore.getState
  await app().loadPersistence()
  expect(app().labPreviewAsset).toBeNull()
  const asset = { kind: 'glb' as const, name: 'session-only.glb', bytes: new Uint8Array([1, 2]) }
  app().setLabPreviewAsset(asset)
  const first = app().labPreviewAsset!.seq
  app().setLabPreviewAsset(null)
  app().setLabPreviewAsset(asset)
  expect(app().labPreviewAsset!.seq).toBeGreaterThan(first)
  expect(app().unsaved).toBe(false)
  await app().savePersistence()
  const serialized = storage.setItem.mock.calls.at(-1)![1]
  expect(JSON.parse(serialized)).not.toHaveProperty('labPreviewAsset')
  expect(serialized).not.toContain(asset.name)
})
