import type { AvatarGimmickSpec } from '../core/vrchatAvatarGimmick'
import type { ContactDesignSpec } from '../core/vrchatContacts'
import type { ConstraintDesignSpec } from '../core/vrchatConstraints'
import type { FxExpressionDesignSpec } from '../core/vrchatFxExpressions'
import type { PlayerDataSpec } from '../core/vrchatPlayerData'
import type { OscGimmickPad } from '../core/vrchatOscPad'
import type { GestureRule, HandPoseInput } from '../core/handTracking'
import type { SpatialAudioParams } from '../core/spatialAudio'
import type { HapticKeyframe, HapticPreset, HapticFormat } from '../core/haptics'
import type { Action, Engine, PresetId, ProfileId } from '../core/actionMap'
import { create } from 'zustand'
import { initialWorkspaceTab, pushWorkspaceTab } from './workspaceRoute'
import { CUSTOM_HEADSET, HEADSETS, type HeadsetId, type HeadsetProfile } from '../core/headsets'
import type { Benchmark, PortfolioArtifact, PortfolioProfile, Snapshot } from '../core/portfolioBuilder'
import type { DeepLink, WorkspaceTab } from '../data/curriculum'
import { getSampleTemplate, SAMPLE_ARTIFACTS } from '../data/samplePortfolio'
import { dictionary, normalizePortfolio, normalizeWorkspaceVersion, record, str, strings, WORKSPACE_VERSION } from '../core/workspaceData'
import { errorMessage } from '../core/display'
import { GENERATOR_IDS, type GeneratorId, type GeneratorOptions } from '../core/generators'
import { AI_PROVIDERS, loadWorkspaceData, saveWorkspaceData, type AiProviderKind, type OscMessage } from '../lib/tauriBridge'

export const VRCHAT_ASSET_MODE_SLUGS = {
  textures: 0, gimmick: 1, 'world-pack': 2, 'prop-glb': 3, 'avatar-rank': 4, atlas: 5,
  shader: 6, udon: 7, outfit: 8, contacts: 9, fx: 10, constraints: 11, playerdata: 12, 'material-audit': 13,
} as const
export interface AiConfig { provider: AiProviderKind; baseUrl: string; model: string }
export interface OscLog extends OscMessage { id: string; direction: 'send' | 'receive'; error?: string }
export interface Toast { id: string; message: string; level: 'info' | 'success' | 'error'; deepLink?: DeepLink; copy?: string; action?: () => void; persistence?: boolean }
interface WorkspaceData {
  schemaVersion: typeof WORKSPACE_VERSION
  selectedHeadsetId: HeadsetId
  customHeadset: HeadsetProfile | null
  completedLessonIds: string[]
  completedProjectIds: string[]
  quizAnswers: Record<string, number>
  drillAnswers: Record<string, number>
  drillUserNotes: Record<string, string>
  artifacts: PortfolioArtifact[]
  snapshots: Snapshot[]
  benchmarks: Benchmark[]
  aiConfig: AiConfig
  profile: PortfolioProfile
}
/** Tool Studio の編集中の状態。タブを移動しても保持し、workspace.json には保存しない */
export interface StudioSession {
  avatarGimmickDraft?: AvatarGimmickSpec
  contactDesignDraft?: ContactDesignSpec
  fxExpressionDraft?: FxExpressionDesignSpec
  constraintDesignDraft?: ConstraintDesignSpec
  playerDataDraft?: PlayerDataSpec
  vrchatAssetMode?: number
  oscGimmickPad?: OscGimmickPad
  tab: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
  handTracking?: {
    pose: HandPoseInput
    rule: GestureRule
    presetId: string
    engine: Engine
    previouslyActive: boolean
  }
  sensory?: {
    mode: 'audio' | 'haptics'
    params: SpatialAudioParams
    engine: Engine
    audioName: string
    preset: HapticPreset
    drafts: Partial<Record<HapticPreset, HapticKeyframe[]>>
    format: HapticFormat
    clipName: string
  }
  actionMap?: {
    preset: PresetId
    drafts: Partial<Record<PresetId, Action[]>>
    selected: number
    targets: ProfileId[]
    engine: Engine
    name: string
  }
  generatorId: GeneratorId
  fileIndex: number
  unrealTarget: NonNullable<GeneratorOptions['unrealTarget']>
  oscParameter: string
  oscPort: string
  listenPort: string
  drafts: Record<string, string>
}
/** 直近に開いた場所。Dashboard のランチャーが使う */
export interface RecentViews { calculatorsPanel?: string; labScene?: string; artifactId?: string }
export type AcademyPanel = 'curriculum' | 'guide' | 'practice' | 'glossary' | 'projects'

type PreviewImage = { width: number; height: number }
export type LabPreviewInput = { name: string } & (
  | { kind: 'glb'; bytes: Uint8Array }
  | (PreviewImage & { kind: 'pbr'; albedo: Uint8Array; normal: Uint8Array; roughness: Uint8Array })
  | (PreviewImage & { kind: 'matcap'; rgba: Uint8Array })
  | (PreviewImage & { kind: 'atlas'; rgba: Uint8Array })
  | (PreviewImage & { kind: 'toon-ramp'; rgba: Uint8Array })
)
export type LabPreviewAsset = LabPreviewInput & { seq: number }

/** ここから下の session 系の値は永続化しない */
interface SessionData {
  labPreviewAsset: LabPreviewAsset | null
  studio: StudioSession
  academyPanel: AcademyPanel
  /** 入門・機材ガイドで開いているモジュール ID。未選択は null。ID の検証は表示側で行う */
  guideModuleId: string | null
  /** ガイドの実ツールリンクで Academy を出た。次に Academy へ戻ったときにガイドを開く */
  guideReturn: boolean
  exportSelection: Record<string, boolean>
  recent: RecentViews
  dailyAnswer: { day: string; choice: number } | null
  heroPaused: boolean
  /** deepLink のたびに増える。同じワークスペース内の移動でも画面を作り直すため */
  navSeq: number
  activeProjectId: string | null
  activeProjectArtifactId: string | null
  unsaved: boolean
}
export interface AppState extends WorkspaceData, SessionData {
  activeTab: WorkspaceTab
  deepLinkPayload: DeepLink | null
  oscLogs: OscLog[]
  oscListening: boolean
  toastQueue: Toast[]
  persistenceStatus: 'idle' | 'loading' | 'ready' | 'error'
  persistenceError: string | null
  setActiveTab: (tab: WorkspaceTab) => void
  restoreTab: (tab: WorkspaceTab) => void
  setAcademyPanel: (panel: AcademyPanel) => void
  setGuideModule: (id: string) => void
  setLabPreviewAsset: (asset: LabPreviewInput | null) => void
  openDeepLink: (link: DeepLink) => void
  clearDeepLink: () => void
  selectHeadset: (id: HeadsetId) => void
  setCustomHeadset: (profile: HeadsetProfile | null) => void
  setLessonCompleted: (id: string, completed?: boolean) => void
  setProjectCompleted: (id: string, completed: boolean) => void
  setActiveProject: (id: string | null) => void
  rememberProjectArtifact: (id: string) => void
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
  setStudio: (changes: Partial<StudioSession>) => void
  openVrchatAssetOsc: (oscGimmickPad: OscGimmickPad, source:
    { mode: 1; draft: AvatarGimmickSpec } | { mode: 9; draft: ContactDesignSpec }
    | { mode: 10; draft: FxExpressionDesignSpec } | { mode: 11; draft: ConstraintDesignSpec }) => void
  setStudioDraft: (key: string, code: string | null) => void
  setExportIncluded: (id: string, included: boolean) => void
  remember: (changes: RecentViews) => void
  answerDaily: (day: string, choice: number) => void
  setHeroPaused: (paused: boolean) => void
  addOscLog: (log: Omit<OscLog, 'id'>) => void
  addOscLogs: (logs: Omit<OscLog, 'id'>[]) => void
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
  schemaVersion: WORKSPACE_VERSION,
  selectedHeadsetId: 'quest-3', customHeadset: null, completedLessonIds: [], completedProjectIds: [],
  quizAnswers: {}, drillAnswers: {}, drillUserNotes: {}, artifacts: structuredClone([...SAMPLE_ARTIFACTS]),
  snapshots: [], benchmarks: [], aiConfig: { provider: 'LocalOpenAi', baseUrl: 'http://127.0.0.1:11434/v1', model: '' },
  profile: { name: '', targetRole: '', focus: '', bio: '', githubUrl: '', xUrl: '', zennUrl: '', setupSteps: '', knownLimitations: '' },
}

const defaultStudio: StudioSession = {
  tab: 0, generatorId: 'unity-xri', fileIndex: 0, unrealTarget: 'quest',
  oscParameter: 'ForgeToggle', oscPort: '9000', listenPort: '9001', drafts: {},
}

/** presetParams 自身が持つ文字列の値だけを返す。継承プロパティや配列、文字列化できない値は無視する */
const ownString = (params: DeepLink['presetParams'], key: string) => {
  const value = Object.hasOwn(params, key) ? params[key] : undefined
  return typeof value === 'string' ? value : undefined
}

/** 外部から来た deepLink の presetParams を、自身の列挙可能なプロパティだけを持つ素のオブジェクトにする */
function sanitizeLink(link: DeepLink): DeepLink {
  const params: unknown = link.presetParams
  return { ...link, presetParams: params !== null && typeof params === 'object' ? Object.fromEntries(Object.entries(params)) : {} }
}

function academyPanelFromLink(link: DeepLink): AcademyPanel {
  if (link.targetTab === 'academy') {
    const panel = ownString(link.presetParams, 'panel')
    if (panel === 'projects' || panel === 'glossary' || panel === 'guide') return panel
    if (panel === 'drills' || panel === 'quizzes' || panel === 'profiles' || panel === 'code-challenges' || panel === 'whiteboard' || panel === 'mock-interview') return 'practice'
  }
  return 'curriculum'
}

/** ガイド宛ての deepLink がモジュールを指定していれば、その値を返す。不正な値は表示側で先頭に倒す */
function guideModuleFromLink(link: DeepLink): string | null {
  return link.targetTab === 'academy' && ownString(link.presetParams, 'panel') === 'guide'
    ? ownString(link.presetParams, 'module') ?? null
    : null
}

function vrchatAssetModeFromParams(params: DeepLink['presetParams']): number | undefined {
  const mode: unknown = Object.hasOwn(params, 'mode') ? params.mode : undefined
  if (typeof mode === 'number' && Number.isInteger(mode) && mode >= 0 && mode <= 13) return mode
  if (typeof mode === 'string' && Object.hasOwn(VRCHAT_ASSET_MODE_SLUGS, mode))
    return VRCHAT_ASSET_MODE_SLUGS[mode as keyof typeof VRCHAT_ASSET_MODE_SLUGS]
  return undefined
}

/** Tool Studio 宛ての deepLink を編集中の状態へ反映する。下書きは残す */
function studioFromLink(studio: StudioSession, link: DeepLink): StudioSession {
  if (link.targetTab !== 'studio') return studio
  const { panel, generatorId, xriVariant, unrealTarget } = link.presetParams
  const generator = GENERATOR_IDS.find((id) => id === generatorId)
  const vrchatAssetMode = panel === 'vrchat-assets' ? vrchatAssetModeFromParams(link.presetParams) : undefined
  return {
    ...studio,
    ...((unrealTarget === 'quest' || unrealTarget === 'pcvr') ? { unrealTarget } : {}),
    tab: panel === 'vrchat-assets' ? 9
      : panel === 'xr-scenario' ? 8
      : panel === 'xr-ci' ? 7
      : panel === 'hand-tracking' ? 6
      : panel === 'sensory' ? 5
      : panel === 'action-map' ? 4
      : generator || panel === 'code' ? 1
      : panel === 'scaffold' ? 2
      : panel === 'virtual-input' ? 3 : 0,
    ...(generator ? { generatorId: generator, fileIndex: xriVariant === 'physics-hand' ? 1 : xriVariant === 'comfort-vignette' ? 2 : 0 } : {}),
    ...(vrchatAssetMode !== undefined ? { vrchatAssetMode } : {}),
  }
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
    schemaVersion: normalizeWorkspaceVersion(data.schemaVersion),
    ...portfolio,
    artifacts: Array.isArray(data.artifacts) ? portfolio.artifacts : structuredClone(defaultWorkspace.artifacts),
    selectedHeadsetId: HEADSETS.find((h) => h.id === data.selectedHeadsetId)?.id ?? defaultWorkspace.selectedHeadsetId,
    customHeadset: Object.keys(custom).length ? {
      ...CUSTOM_HEADSET, name: str(custom.name, 'Custom'),
      width: positive(custom.width) ? custom.width : 0, height: positive(custom.height) ? custom.height : 0,
      fovHorizontal: positive(custom.fovHorizontal) ? custom.fovHorizontal : 0,
      fovVertical: positive(custom.fovVertical) ? custom.fovVertical : 0,
      refreshRates: Array.isArray(custom.refreshRates) ? custom.refreshRates.filter(positive) : [],
      gpuArchitecture: custom.gpuArchitecture === 'Tile-Based' ? 'Tile-Based' : 'Immediate-Mode',
      fovEstimated: custom.fovEstimated === true, resolutionEstimated: custom.resolutionEstimated === true,
    } : null,
    completedLessonIds: [...new Set(strings(data.completedLessonIds))],
    completedProjectIds: [...new Set(strings(data.completedProjectIds))],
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
  let previewSeq = 0
  let hydrated = false
  let hydration: Promise<void> | undefined
  let pendingSave: Promise<void> = Promise.resolve()
  const editsBeforeLoad: WorkspaceEdit[] = []
  const edit = (apply: WorkspaceEdit) => {
    if (!hydrated) editsBeforeLoad.push(apply)
    set((state) => {
      const changes = apply(state)
      const changed = Object.entries(changes).some(([key, value]) => state[key as keyof WorkspaceData] !== value)
      return changed ? { ...changes, unsaved: true } : changes
    })
  }

  return {
    ...defaultWorkspace, activeTab: initialWorkspaceTab(), deepLinkPayload: null,
    academyPanel: 'curriculum', guideModuleId: null, guideReturn: false,
    oscLogs: [], oscListening: false, toastQueue: [], persistenceStatus: 'idle', persistenceError: null,
    studio: defaultStudio, exportSelection: {}, recent: {}, dailyAnswer: null, heroPaused: false, activeProjectId: null, activeProjectArtifactId: null, navSeq: 0, unsaved: false,
    setActiveTab: (activeTab) => {
      pushWorkspaceTab(activeTab)
      set((state) => {
        if (state.activeTab === activeTab) return { deepLinkPayload: null }
        const back = activeTab === 'academy' && state.guideReturn
        return {
          activeTab, deepLinkPayload: null,
          academyPanel: back ? 'guide' : 'curriculum',
          guideReturn: activeTab === 'academy' ? false : state.guideReturn,
        }
      })
    },
    // ブラウザーの戻る・進むによる移動。サイドナビと違い、ガイドへの戻り先は引き継がない
    restoreTab: (activeTab) => set((state) => state.activeTab === activeTab ? state
      : { activeTab, deepLinkPayload: null, academyPanel: 'curriculum', guideReturn: false }),
    setAcademyPanel: (academyPanel) => set({ academyPanel }),
    setGuideModule: (guideModuleId) => set({ guideModuleId }),
    labPreviewAsset: null,
    setLabPreviewAsset: asset => set({ labPreviewAsset: asset && { ...asset, seq: ++previewSeq } }),
    openDeepLink: (link) => {
      const deepLinkPayload = sanitizeLink(link)
      pushWorkspaceTab(deepLinkPayload.targetTab)
      set((state) => ({
        activeTab: deepLinkPayload.targetTab, deepLinkPayload,
        academyPanel: academyPanelFromLink(deepLinkPayload),
        guideModuleId: guideModuleFromLink(deepLinkPayload) ?? state.guideModuleId,
        guideReturn: deepLinkPayload.targetTab === 'academy' ? false
          : (state.activeTab === 'academy' && state.academyPanel === 'guide') || state.guideReturn,
        navSeq: state.navSeq + 1, studio: studioFromLink(state.studio, deepLinkPayload),
      }))
    },
    clearDeepLink: () => set({ deepLinkPayload: null }),
    selectHeadset: (selectedHeadsetId) => edit(() => ({ selectedHeadsetId })),
    setCustomHeadset: (customHeadset) => edit(() => ({ customHeadset: customHeadset ? { ...customHeadset, id: 'custom' } : null })),
    setLessonCompleted: (id, completed = true) => edit((state) => ({
      completedLessonIds: completed ? [...new Set([...state.completedLessonIds, id])] : state.completedLessonIds.filter((item) => item !== id),
    })),
    setProjectCompleted: (id, completed) => edit((state) => ({
      completedProjectIds: completed ? [...new Set([...state.completedProjectIds, id])] : state.completedProjectIds.filter((item) => item !== id),
    })),
    setActiveProject: (activeProjectId) => set((state) => ({
      activeProjectId,
      activeProjectArtifactId: state.activeProjectId === activeProjectId ? state.activeProjectArtifactId : null,
    })),
    rememberProjectArtifact: (activeProjectArtifactId) => set((state) =>
      state.activeProjectId ? { activeProjectArtifactId } : {}),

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
      artifacts: state.artifacts.map((item) => getSampleTemplate(item)?.snapshotIds.includes(id) ? item :
        { ...item, snapshotIds: item.snapshotIds.filter((itemId) => itemId !== id) }),
    })),
    saveBenchmark: (benchmark) => edit((state) => ({ benchmarks: upsert(state.benchmarks, benchmark) })),
    removeBenchmark: (id) => edit((state) => ({
      benchmarks: state.benchmarks.filter((item) => item.id !== id),
      artifacts: state.artifacts.map((item) => getSampleTemplate(item)?.benchmarkIds.includes(id) ? item :
        { ...item, benchmarkIds: item.benchmarkIds.filter((itemId) => itemId !== id) }),
    })),
    setOscListening: (oscListening) => set({ oscListening }),
    setStudio: (changes) => set((state) => ({ studio: { ...state.studio, ...changes } })),
    openVrchatAssetOsc: (oscGimmickPad, source) => get().setStudio({
      oscGimmickPad, vrchatAssetMode: source.mode, tab: 0,
      ...(source.mode === 1 ? { avatarGimmickDraft: source.draft }
        : source.mode === 9 ? { contactDesignDraft: source.draft }
        : source.mode === 10 ? { fxExpressionDraft: source.draft }
        : { constraintDesignDraft: source.draft }),
    }),
    setStudioDraft: (key, code) => set((state) => {
      const drafts = { ...state.studio.drafts }
      if (code === null) delete drafts[key]
      else drafts[key] = code
      return { studio: { ...state.studio, drafts } }
    }),
    setExportIncluded: (id, included) => set((state) => ({ exportSelection: { ...state.exportSelection, [id]: included } })),
    remember: (changes) => set((state) => ({ recent: { ...state.recent, ...changes } })),
    answerDaily: (day, choice) => set({ dailyAnswer: { day, choice } }),
    setHeroPaused: (heroPaused) => set({ heroPaused }),
    addOscLog: (log) => get().addOscLogs([log]),
    addOscLogs: (logs) => set((state) => ({
      oscLogs: [...state.oscLogs, ...logs.slice(-500).map((log) => ({ ...log, id: sessionId() }))].slice(-500),
    })),
    clearOscLogs: () => set({ oscLogs: [] }),
    setAiConfig: (changes) => edit((state) => ({ aiConfig: { ...state.aiConfig, ...changes } })),
    setProfile: (changes) => edit((state) => ({ profile: { ...state.profile, ...changes } })),
    pushToast: (toast) => set((state) => ({ toastQueue: [...state.toastQueue, { ...toast, id: sessionId() }] })),
    dismissToast: (id) => set((state) => ({ toastQueue: state.toastQueue.filter((toast) => toast.id !== id) })),
    loadPersistence: () => {
      if (hydrated) return Promise.resolve()
      if (hydration) return hydration
      set({ persistenceStatus: 'loading', persistenceError: null })
      hydration = loadWorkspaceData().then(({ data: raw, warning }) => {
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
        set({ ...workspace, unsaved: needsSave, persistenceStatus: 'ready', persistenceError: null, toastQueue: get().toastQueue.filter((t) => !t.persistence) })
        if (warning) get().pushToast({ level: 'error', message: warning })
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
          const saved = pickWorkspace(get())
          await saveWorkspaceData(saved)
          const unsaved = persistentKeys.some((key) => get()[key] !== saved[key])
          set({ unsaved, persistenceStatus: 'ready', persistenceError: null, toastQueue: get().toastQueue.filter((t) => !t.persistence) })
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
