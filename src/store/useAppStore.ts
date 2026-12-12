import { create } from 'zustand'
import { HEADSETS, type HeadsetId, type HeadsetProfile } from '../core/headsets'
import type { Benchmark, PortfolioArtifact, PortfolioProfile, Snapshot } from '../core/portfolioBuilder'
import type { DeepLink, WorkspaceTab } from '../data/curriculum'
import { SAMPLE_ARTIFACT } from '../data/samplePortfolio'
import { dictionary, normalizePortfolio, record, str, strings } from '../core/workspaceData'
import { errorMessage } from '../core/display'
import { AI_PROVIDERS, loadWorkspaceData, saveWorkspaceData, type AiProviderKind, type OscMessage } from '../lib/tauriBridge'

export interface AiConfig { provider: AiProviderKind; baseUrl: string; model: string }
export interface OscLog extends OscMessage { id: string; direction: 'send' | 'receive'; error?: string }
export interface Toast { id: string; message: string; level: 'info' | 'success' | 'error'; deepLink?: DeepLink; copy?: string; action?: () => void; persistence?: boolean }
interface WorkspaceData {
  selectedHeadsetId: HeadsetId
  customHeadset: HeadsetProfile | null
  completedLessonIds: string[]
  quizAnswers: Record<string, number>
  drillAnswers: Record<string, number>
  drillUserNotes: Record<string, string>
  artifacts: PortfolioArtifact[]
  snapshots: Snapshot[]
  benchmarks: Benchmark[]
  aiConfig: AiConfig
  profile: PortfolioProfile
}
export interface AppState extends WorkspaceData {
  activeTab: WorkspaceTab
  deepLinkPayload: DeepLink | null
  oscLogs: OscLog[]
  oscListening: boolean
  toastQueue: Toast[]
  persistenceStatus: 'idle' | 'loading' | 'ready' | 'error'
  persistenceError: string | null
  setActiveTab: (tab: WorkspaceTab) => void
  openDeepLink: (link: DeepLink) => void
  clearDeepLink: () => void
  selectHeadset: (id: HeadsetId) => void
  setCustomHeadset: (profile: HeadsetProfile | null) => void
  setLessonCompleted: (id: string, completed?: boolean) => void
  answerQuiz: (id: string, selectedIndex: number) => void
  answerDrill: (id: string, selectedIndex: number) => void
  setDrillUserNote: (id: string, note: string) => void
  saveArtifact: (artifact: PortfolioArtifact) => void
  removeArtifact: (id: string) => void
  moveArtifact: (id: string, delta: -1 | 1) => void
  saveSnapshot: (snapshot: Snapshot) => void
  removeSnapshot: (id: string) => void
  saveBenchmark: (benchmark: Benchmark) => void
  removeBenchmark: (id: string) => void
  setOscListening: (listening: boolean) => void
  addOscLog: (log: Omit<OscLog, 'id'>) => void
  clearOscLogs: () => void
  setAiConfig: (changes: Partial<AiConfig>) => void
  setProfile: (changes: Partial<PortfolioProfile>) => void
  pushToast: (toast: Omit<Toast, 'id'>) => void
  dismissToast: (id: string) => void
  loadPersistence: () => Promise<void>
  resetWorkspace: () => Promise<void>
  savePersistence: () => Promise<void>
}

const defaultWorkspace: WorkspaceData = {
  selectedHeadsetId: 'quest-3', customHeadset: null, completedLessonIds: [],
  quizAnswers: {}, drillAnswers: {}, drillUserNotes: {}, artifacts: [structuredClone(SAMPLE_ARTIFACT)],
  snapshots: [], benchmarks: [], aiConfig: { provider: 'LocalOpenAi', baseUrl: 'http://127.0.0.1:11434/v1', model: '' },
  profile: { name: '', targetRole: '', focus: '', bio: '', githubUrl: '', xUrl: '', zennUrl: '', setupSteps: '', knownLimitations: '' },
}

const persistentKeys = Object.keys(defaultWorkspace) as (keyof WorkspaceData)[]
const pickWorkspace = (state: WorkspaceData): WorkspaceData =>
  Object.fromEntries(persistentKeys.map((key) => [key, state[key]])) as unknown as WorkspaceData

function readWorkspace(raw: unknown): WorkspaceData {
  const data = record(raw)
  const ai = record(data.aiConfig)
  const custom = record(data.customHeadset)
  const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0
  const answers = (v: unknown) => dictionary(v, (n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 4)
  const portfolio = normalizePortfolio(data)
  return {
    ...portfolio,
    artifacts: Array.isArray(data.artifacts) ? portfolio.artifacts : structuredClone(defaultWorkspace.artifacts),
    selectedHeadsetId: HEADSETS.find((h) => h.id === data.selectedHeadsetId)?.id ?? defaultWorkspace.selectedHeadsetId,
    customHeadset: Object.keys(custom).length ? {
      id: 'custom', name: str(custom.name, 'Custom'),
      width: positive(custom.width) ? custom.width : 0, height: positive(custom.height) ? custom.height : 0,
      fovHorizontal: positive(custom.fovHorizontal) ? custom.fovHorizontal : 0,
      fovVertical: positive(custom.fovVertical) ? custom.fovVertical : 0,
      refreshRates: Array.isArray(custom.refreshRates) ? custom.refreshRates.filter(positive) : [],
      gpuArchitecture: custom.gpuArchitecture === 'Tile-Based' ? 'Tile-Based' : 'Immediate-Mode',
      fovEstimated: custom.fovEstimated === true, resolutionEstimated: custom.resolutionEstimated === true,
    } : null,
    completedLessonIds: [...new Set(strings(data.completedLessonIds))],
    quizAnswers: answers(data.quizAnswers), drillAnswers: answers(data.drillAnswers),
    drillUserNotes: dictionary(data.drillUserNotes, (v): v is string => typeof v === 'string'),
    aiConfig: {
      provider: AI_PROVIDERS.find((p) => p === ai.provider) ?? defaultWorkspace.aiConfig.provider,
      baseUrl: str(ai.baseUrl, defaultWorkspace.aiConfig.baseUrl), model: str(ai.model),
    },
  }
}

function upsert<T extends { id: string }>(items: T[], item: T) {
  return items.some((previous) => previous.id === item.id)
    ? items.map((previous) => previous.id === item.id ? item : previous)
    : [...items, item]
}
let nextId = 0
const sessionId = () => String(++nextId)
let saveTimer: ReturnType<typeof setTimeout> | undefined
type WorkspaceEdit = (workspace: WorkspaceData) => Partial<WorkspaceData>

export const useAppStore = create<AppState>((set, get) => {
  let hydrated = false
  let hydration: Promise<void> | undefined
  let pendingSave: Promise<void> = Promise.resolve()
  const editsBeforeLoad: WorkspaceEdit[] = []
  const edit = (apply: WorkspaceEdit) => {
    if (!hydrated) editsBeforeLoad.push(apply)
    set(apply)
  }

  return {
    ...defaultWorkspace, activeTab: 'dashboard', deepLinkPayload: null,
    oscLogs: [], oscListening: false, toastQueue: [], persistenceStatus: 'idle', persistenceError: null,
    setActiveTab: (activeTab) => set({ activeTab, deepLinkPayload: null }),
    openDeepLink: (deepLinkPayload) => set({ activeTab: deepLinkPayload.targetTab, deepLinkPayload }),
    clearDeepLink: () => set({ deepLinkPayload: null }),
    selectHeadset: (selectedHeadsetId) => edit(() => ({ selectedHeadsetId })),
    setCustomHeadset: (customHeadset) => edit(() => ({ customHeadset: customHeadset ? { ...customHeadset, id: 'custom' } : null })),
    setLessonCompleted: (id, completed = true) => edit((state) => ({
      completedLessonIds: completed ? [...new Set([...state.completedLessonIds, id])] : state.completedLessonIds.filter((item) => item !== id),
    })),
    answerQuiz: (id, selectedIndex) => edit((state) => ({ quizAnswers: { ...state.quizAnswers, [id]: selectedIndex } })),
    answerDrill: (id, selectedIndex) => edit((state) => ({ drillAnswers: { ...state.drillAnswers, [id]: selectedIndex } })),
    setDrillUserNote: (id, note) => edit((state) => ({ drillUserNotes: { ...state.drillUserNotes, [id]: note } })),
    saveArtifact: (artifact) => edit((state) => ({ artifacts: upsert(state.artifacts, artifact) })),
    removeArtifact: (id) => edit((state) => ({ artifacts: state.artifacts.filter((item) => item.id !== id) })),
    moveArtifact: (id, delta) => edit((state) => {
      const index = state.artifacts.findIndex((item) => item.id === id)
      const destination = index + delta
      if (index < 0 || destination < 0 || destination >= state.artifacts.length) return {}
      const artifacts = state.artifacts.slice()
      const [artifact] = artifacts.splice(index, 1)
      artifacts.splice(destination, 0, artifact)
      return { artifacts }
    }),
    saveSnapshot: (snapshot) => edit((state) => ({ snapshots: upsert(state.snapshots, snapshot) })),
    removeSnapshot: (id) => edit((state) => ({
      snapshots: state.snapshots.filter((item) => item.id !== id),
      artifacts: state.artifacts.map((item) => ({ ...item, snapshotIds: item.snapshotIds.filter((itemId) => itemId !== id) })),
    })),
    saveBenchmark: (benchmark) => edit((state) => ({ benchmarks: upsert(state.benchmarks, benchmark) })),
    removeBenchmark: (id) => edit((state) => ({
      benchmarks: state.benchmarks.filter((item) => item.id !== id),
      artifacts: state.artifacts.map((item) => ({ ...item, benchmarkIds: item.benchmarkIds.filter((itemId) => itemId !== id) })),
    })),
    setOscListening: (oscListening) => set({ oscListening }),
    addOscLog: (log) => set((state) => ({ oscLogs: [...state.oscLogs.slice(-499), { ...log, id: sessionId() }] })),
    clearOscLogs: () => set({ oscLogs: [] }),
    setAiConfig: (changes) => edit((state) => ({ aiConfig: { ...state.aiConfig, ...changes } })),
    setProfile: (changes) => edit((state) => ({ profile: { ...state.profile, ...changes } })),
    pushToast: (toast) => set((state) => ({ toastQueue: [...state.toastQueue, { ...toast, id: sessionId() }] })),
    dismissToast: (id) => set((state) => ({ toastQueue: state.toastQueue.filter((toast) => toast.id !== id) })),
    loadPersistence: () => {
      if (hydrated) return Promise.resolve()
      if (hydration) return hydration
      set({ persistenceStatus: 'loading', persistenceError: null })
      hydration = loadWorkspaceData().then((raw) => {
        let workspace = readWorkspace(raw)
        const needsSave = editsBeforeLoad.length > 0
        try {
          for (const apply of editsBeforeLoad) {
            try {
              workspace = { ...workspace, ...apply(workspace) }
            } catch {
              // A failed edit must not block subsequent edits or future saves.
              continue
            }
          }
        } finally {
          editsBeforeLoad.length = 0
        }
        hydrated = true
        set({ ...workspace, persistenceStatus: 'ready', persistenceError: null, toastQueue: get().toastQueue.filter((t) => !t.persistence) })
        if (needsSave) return get().savePersistence()
      }).catch((error: unknown) => {
        const message = errorMessage(error, 'ワークスペースを読み込めませんでした')
        set({ persistenceStatus: 'error', persistenceError: message })
        if (!get().toastQueue.some((t) => t.persistence && t.message === message)) {
          get().pushToast({ level: 'error', message, persistence: true })
        }
      }).finally(() => { hydration = undefined })
      return hydration
    },
    resetWorkspace: async () => {
      await hydration
      clearTimeout(saveTimer)
      await pendingSave
      await saveWorkspaceData(structuredClone(defaultWorkspace))
    },
    savePersistence: async () => {
      if (!hydrated) {
        await get().loadPersistence()
        if (!hydrated) return
      }
      clearTimeout(saveTimer)
      pendingSave = pendingSave.then(async () => {
        try {
          await saveWorkspaceData(pickWorkspace(get()))
          set({ persistenceStatus: 'ready', persistenceError: null, toastQueue: get().toastQueue.filter((t) => !t.persistence) })
        } catch (error) {
          const message = error instanceof DOMException && error.name === 'QuotaExceededError'
            ? '保存容量が不足しているため、スナップショットは PNG 保存を使ってください。'
            : errorMessage(error, 'ワークスペースを保存できませんでした')
          if (get().persistenceError !== message) {
            get().pushToast({ level: 'error', message, persistence: true })
          }
          set({ persistenceStatus: 'error', persistenceError: message })
        }
      })
      await pendingSave
    },
  }
})

useAppStore.subscribe((state, previous) => {
  if (previous.persistenceStatus === 'loading' ||
    (state.persistenceStatus !== 'ready' && state.persistenceStatus !== 'error') ||
    !persistentKeys.some((key) => state[key] !== previous[key])) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => { void state.savePersistence() }, 150)
})
