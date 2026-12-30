import type { DeployAssetFile, UnityDeployPlanItem } from '../core/unityDirectDeploy'
import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { strToU8, zipSync } from 'fflate'
import { normalizeDashes } from '../core/content'
import type { BundleFile } from '../core/portfolioBuilder'

export type OscArg =
  | { type: 'int' | 'float'; value: number }
  | { type: 'string'; value: string }
  | { type: 'bool'; value: boolean }
export interface OscMessage { address: string; args: OscArg[]; source: string; timestamp_ms: number }
export interface OscSendRequest { host: string; port: number; address: string; args: OscArg[] }

export const AI_PROVIDERS = ['LocalOpenAi', 'CodexCli', 'ClaudeCli', 'GeminiCli', 'GrokCli'] as const
export type AiProviderKind = typeof AI_PROVIDERS[number]
export interface AiProviderStatus {
  kind: AiProviderKind
  available: boolean
  executable: string | null
  ollamaPath: string | null
  geminiScriptPath: string | null
}
export interface AiMessage { role: 'system' | 'user' | 'assistant'; content: string }
export interface AiChatRequest { provider: AiProviderKind; baseUrl?: string; model?: string; messages: AiMessage[] }
export interface AiChatResponse { provider: AiProviderKind; model: string | null; content: string }

export const WORKSPACE_STORAGE_KEY = 'vr-forge.workspace'
const MAX_AI_BYTES = 128 * 1024
const noUdp = () => new Error('ブラウザプレビューでは UDP を使えません')
const inTauri = () => typeof window !== 'undefined' && isTauri()

export interface PlatformCapabilities {
  platform: 'web' | 'desktop'
  localProjectAudit: boolean
  directProjectExport: boolean
  adbDeviceHub: boolean
  openXrRuntime: boolean
  systemTelemetry: boolean
  oscUdp: boolean
  oscRecording: boolean
  vrchatAvatars: boolean
  aiChatCancellation: boolean
  windowState: boolean
}

export function getPlatformCapabilities(): PlatformCapabilities {
  const desktop = inTauri()
  return {
    platform: desktop ? 'desktop' : 'web',
    localProjectAudit: desktop, directProjectExport: desktop,
    adbDeviceHub: desktop, openXrRuntime: desktop, systemTelemetry: desktop,
    oscUdp: desktop, oscRecording: desktop, vrchatAvatars: desktop,
    aiChatCancellation: true, windowState: desktop,
  }
}

export interface OpenXrRuntime {
  status: 'available' | 'unavailable'
  name: string | null
  manifestPath: string | null
  source: 'environment' | 'registry' | 'xdg' | null
  steamVrDetected: boolean
}

export interface SystemTelemetry {
  os: string
  architecture: string
  logicalCpuCount: number | null
  availableMemoryBytes: number | null
  gpuName: string | null
}

export interface ProjectAuditReport {
  projectName: string
  engines: ('Unity' | 'Unreal' | 'Godot' | 'Blender')[]
  filesScanned: number
  limit: 'files' | 'time' | 'canceled' | null
  skippedEntries: number
  unityPackages: Record<string, string>
  unitySettings: Record<string, string>
  unrealSettings: Record<string, string>
  godotSettings?: Record<string, string>
  blendFiles: number
  textureCount: number
  largeTextureCount: number
  largeTextures: { relativePath: string; bytes: number }[]
}

export interface ExportFile { relativePath: string; content: string }
export interface OscRecordingStatus { recording: boolean; packetCount: number; limitReached: boolean }
export interface OscRecordedPacket { offsetUs: number; source: string; bytesBase64: string }
export interface OscReplayPacket { offsetUs: number; messages: OscMessage[] }
export interface VrchatOscEndpoint { address: string; type: string }
export interface VrchatOscAvatar {
  id: string
  name: string
  parameters: { name: string; input: VrchatOscEndpoint | null; output: VrchatOscEndpoint | null }[]
}

function desktopInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!inTauri()) return Promise.reject(new Error('この機能はデスクトップ版で利用できます'))
  return invoke<T>(command, args)
}

export const inspectOpenXrRuntime = (): Promise<OpenXrRuntime> => inTauri()
  ? invoke('inspect_openxr_runtime')
  : Promise.resolve({ status: 'unavailable', name: null, manifestPath: null, source: null, steamVrDetected: false })
export const getSystemTelemetry = (): Promise<SystemTelemetry | null> => inTauri()
  ? invoke('get_system_telemetry')
  : Promise.resolve(null)
export const pickProjectDirectory = (forExport = false) => desktopInvoke<string | null>('pick_project_directory', { forExport })
export function scanLocalProject(rootPath: string, onProgress?: (filesScanned: number) => void) {
  return desktopInvoke<ProjectAuditReport>('scan_local_project', {
    rootPath, ...(inTauri() && onProgress ? { progress: new Channel(onProgress) } : {}),
  })
}
export const cancelProjectScan = () => desktopInvoke<void>('cancel_project_scan')
export const writeProjectFiles = (targetDir: string, files: readonly ExportFile[]) =>
  desktopInvoke<number>('write_project_files', { targetDir, files })
export const startOscRecording = () => desktopInvoke<OscRecordingStatus>('start_osc_recording')
export const stopOscRecording = () => desktopInvoke<OscRecordingStatus>('stop_osc_recording')
export const getOscRecordingStatus = () => desktopInvoke<OscRecordingStatus>('get_osc_recording_status')
export const getOscRecording = () => desktopInvoke<OscRecordedPacket[]>('get_osc_recording')
export const replayOscRecording = () => desktopInvoke<OscReplayPacket[]>('replay_osc_recording')
export const listVrchatOscAvatars = () => desktopInvoke<VrchatOscAvatar[]>('list_vrchat_osc_avatars')

export type OscBundleMessage = Pick<OscSendRequest, 'address' | 'args'>
export interface OscMockRule {
  id: string
  matchAddress: string
  replyHost: string
  replyPort: number
  replyAddress: string
  replyArgs: OscArg[]
  enabled: boolean
}
export async function oscSendBundle(host: string, port: number, messages: readonly OscBundleMessage[]) {
  if (!inTauri()) throw noUdp()
  await invoke('osc_send_bundle', { host, port, messages })
}
export const oscSetMockRules = (rules: readonly OscMockRule[]) => desktopInvoke<number>('osc_set_mock_rules', { rules })
export const oscGetMockRules = () => desktopInvoke<OscMockRule[]>('osc_get_mock_rules')

export async function oscSend(request: OscSendRequest): Promise<void> {
  if (!inTauri()) throw noUdp()
  await invoke('osc_send', { ...request })
}
export async function oscStartListener(port: number, allowLan = false, onMessages?: (messages: OscMessage[]) => void): Promise<void> {
  if (!inTauri()) throw noUdp()
  await invoke('osc_start_listener', { port, allowLan, ...(onMessages ? { messages: new Channel(onMessages) } : {}) })
}
export async function oscStopListener(): Promise<void> {
  if (inTauri()) await invoke('osc_stop_listener')
}
export async function listenOscMessages(handler: (message: OscMessage) => void): Promise<UnlistenFn> {
  return inTauri() ? listen<OscMessage>('osc://message', ({ payload }) => handler(payload)) : () => {}
}

interface WorkspaceLoad {
  data: unknown
  warning: string | null
}

export async function loadWorkspaceData(): Promise<WorkspaceLoad> {
  if (inTauri()) return invoke('load_workspace_data')
  const value = globalThis.localStorage.getItem(WORKSPACE_STORAGE_KEY)
  return { data: value === null ? null : JSON.parse(value), warning: null }
}
export async function saveWorkspaceData(data: object): Promise<void> {
  if (inTauri()) return invoke('save_workspace_data', { data })
  globalThis.localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(data))
}

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return name
}

export async function exportTextFile(defaultName: string, content: string): Promise<string | null> {
  return inTauri()
    ? invoke('export_text_file', { defaultName, content })
    : download(defaultName, new Blob([content], { type: defaultName.endsWith('.html') ? 'text/html;charset=utf-8' : 'text/plain;charset=utf-8' }))
}

export async function exportPngFile(defaultName: string, content: string): Promise<string | null> {
  const pngBase64 = content.replace(/^data:image\/png;base64,/, '')
  if (!pngBase64.startsWith('iVBORw0KGgo')) throw new Error('PNG データが無効です')
  return inTauri()
    ? invoke('export_png_file', { defaultName, pngBase64 })
    : download(defaultName, new Blob([Uint8Array.from(atob(pngBase64), (char) => char.charCodeAt(0))], { type: 'image/png' }))
}

export async function exportVideoFile(defaultName: string, blob: Blob): Promise<string | null> {
  if (blob.type !== 'video/webm' || !blob.size || blob.size > 64 * 1024 ** 2) {
    throw new Error('64 MiB 以下の WebM 動画を選んでください。')
  }
  if (!inTauri()) return download(defaultName, blob)
  return invoke('save_video_file', { defaultName, videoBase64: await blobBase64(blob) })
}

function blobBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1])
    reader.readAsDataURL(blob)
  })
}

interface BinaryFile { relativePath: string; content: string | Uint8Array }

export function zipBundle(files: readonly (BundleFile | BinaryFile)[]) {
  const payload: Record<string, Uint8Array> = Object.create(null)
  for (const file of files) {
    const path = file.relativePath.replace(/\\/g, '/')
    if (/[:\u0000]/.test(path) || path.split('/').some((part) => !part || part === '..' || /[. ]$/.test(part)) ||
      Object.hasOwn(payload, path)) throw new Error(`無効または重複したバンドルパス ${path}`)
    payload[path] = typeof file.content !== 'string' ? file.content :
      'isBase64' in file && file.isBase64 ? Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0)) : strToU8(file.content)
  }
  return zipSync(payload, { level: 0 })
}

export async function exportPortfolioBundle(files: readonly BundleFile[]): Promise<string | null> {
  if (inTauri()) {
    try {
      return await invoke<string>('export_portfolio_bundle', {
        files: files.map((file) => ({ relative_path: file.relativePath, content: file.content, is_base64: file.isBase64 })),
      })
    } catch (error) {
      if (error === 'Portfolio bundle export canceled') return null
      throw error
    }
  }
  const data = new Uint8Array(zipBundle(files))
  return download('vr-forge-portfolio.zip', new Blob([data], { type: 'application/zip' }))
}

export async function aiDetectProviders(): Promise<AiProviderStatus[]> {
  if (inTauri()) return invoke('ai_detect_providers')
  return AI_PROVIDERS.map((kind) => ({
    kind, available: kind === 'LocalOpenAi', executable: null, ollamaPath: null, geminiScriptPath: null,
  }))
}

function httpBase(value: string) {
  const url = new URL(value.trim())
  if (!/^https?:\/\//i.test(value.trim()) || value.includes('\\') || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    value.includes('?') || value.includes('#') || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('認証情報、クエリ、フラグメントを含まない HTTP(S) URL を指定してください')
  }
  return url
}

async function readJson(url: URL, signal: AbortSignal, init?: RequestInit): Promise<unknown> {
  const response = await fetch(url, { ...init, signal, redirect: 'error', credentials: 'omit' })
  if (!response.ok || !response.body) throw new Error(`AI サーバーから応答を取得できません (HTTP ${response.status})`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytes = 0
  let text = ''
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) return JSON.parse(text + decoder.decode())
      bytes += part.value.byteLength
      if (bytes > MAX_AI_BYTES) {
        void reader.cancel()
        throw new Error('AI 応答が 128 KiB を超えました')
      }
      text += decoder.decode(part.value, { stream: true })
    }
  } finally { reader.releaseLock() }
}

const field = (value: unknown, key: string): unknown =>
  value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
function parseModels(list: unknown, key: 'id' | 'name') {
  if (!Array.isArray(list)) throw new Error('モデル一覧の形式が無効です')
  const names = list.map((entry) => field(entry, key) ?? (key === 'name' ? field(entry, 'model') : undefined))
    .filter((name): name is string => typeof name === 'string' && name.trim().length > 0)
  return [...new Set(names)].sort()
}
function openAiPath(base: URL, suffix: string) {
  const url = new URL(base)
  url.pathname = `${base.pathname.replace(/\/$/, '')}/${suffix}`
  return url
}

export async function aiListLocalModels(baseUrl: string): Promise<string[]> {
  if (inTauri()) return invoke('ai_list_local_models', { baseUrl })
  const base = httpBase(baseUrl)
  const signal = AbortSignal.timeout(5000)
  try {
    return parseModels(field(await readJson(openAiPath(base, 'models'), signal), 'data'), 'id')
  } catch (error) {
    if (signal.aborted) throw error
    return parseModels(field(await readJson(new URL('/api/tags', base), signal), 'models'), 'name')
  }
}

const webChats = new Map<number, AbortController>()
let chatSequence = 0
export const nextAiChatRequestId = () => ++chatSequence

export async function cancelAiChat(requestId?: number): Promise<boolean> {
  if (inTauri()) return invoke('cancel_ai_chat', { requestId })
  const controller = webChats.get(requestId ?? chatSequence)
  controller?.abort()
  return !!controller
}

export async function aiChat(req: AiChatRequest, requestId = nextAiChatRequestId()): Promise<AiChatResponse> {
  if (inTauri()) return invoke('ai_chat', { req, requestId })
  if (req.provider !== 'LocalOpenAi') throw new Error('Cloud CLI はデスクトップアプリで利用できます')
  const model = req.model?.trim()
  if (!model || !req.baseUrl) throw new Error('ベース URL とモデル名を指定してください')
  if (model.startsWith('-') || /[\u0000-\u001f\u007f]/.test(model) || new TextEncoder().encode(model).length > 256) {
    throw new Error('モデル名が無効です')
  }
  const messagesSize = req.messages.reduce((sum, message) => sum + new TextEncoder().encode(message.content).length, 0)
  if (messagesSize > MAX_AI_BYTES || !req.messages.some((message) => message.role === 'user' && message.content.trim())) {
    throw new Error('128 KiB 以内でユーザーのメッセージを指定してください')
  }
  const controller = new AbortController()
  webChats.set(requestId, controller)
  let result: unknown
  try {
    result = await readJson(openAiPath(httpBase(req.baseUrl), 'chat/completions'),
      AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: req.messages, stream: false }),
      })
  } finally {
    webChats.delete(requestId)
  }
  const choices = field(result, 'choices')
  const content = Array.isArray(choices) ? field(field(choices[0], 'message'), 'content') : undefined
  if (typeof content !== 'string' || !content.trim()) throw new Error('AI 応答に本文がありません')
  return { provider: req.provider, model, content: normalizeDashes(content) }
}

export interface AdbStatus { available: boolean; path: string | null; version: string | null }
export interface DeviceFileEntry {
  name: string
  path: string
  isDir: boolean
  sizeBytes: number | null
  modified: string
}
export const adbListDeviceFiles = (serial: string, remoteDir: string) =>
  desktopInvoke<DeviceFileEntry[]>('adb_list_device_files', { serial, remoteDir })
export const adbPullDeviceFile = (serial: string, remotePath: string) =>
  desktopInvoke<string | null>('adb_pull_device_file', { serial, remotePath })
export const adbPushDeviceFile = (serial: string, remoteDir: string) =>
  desktopInvoke<string | null>('adb_push_device_file', { serial, remoteDir })

export interface AdbDevice {
  serial: string
  state: string
  connection: 'USB' | 'Wi-Fi'
  manufacturer: string | null
  model: string | null
  api: number | null
  battery: number | null
  temperature: number | null
  resolution: string | null
}
export interface AdbLogLine { text: string }
export type LogcatPreset = 'all' | 'unity' | 'unreal' | 'openxr' | 'errors'
export interface OpenXrDiagnostics {
  active: OpenXrRuntime
  candidates: (Omit<OpenXrRuntime, 'source'> & { source: 'manifest' })[]
  layers: { name: string; manifestPath: string; kind: 'Implicit' | 'Explicit' | 'XR_API_LAYER_PATH'; disabled: boolean }[]
  advice: string[]
}

export const detectAdb = (): Promise<AdbStatus> => inTauri()
  ? invoke('detect_adb')
  : Promise.resolve({ available: false, path: null, version: null })
export const adbListDevices = (): Promise<AdbDevice[]> => inTauri() ? invoke('adb_list_devices') : Promise.resolve([])
export const adbListPackages = (serial: string, thirdPartyOnly = true): Promise<string[]> => inTauri()
  ? invoke('adb_list_packages', { serial, thirdPartyOnly }) : Promise.resolve([])
export const adbPickApkFile = (): Promise<string | null> => inTauri() ? invoke('adb_pick_apk_file') : Promise.resolve(null)
export const adbInstallApk = (serial: string, apkPath: string) =>
  desktopInvoke<string>('adb_install_apk', { serial, apkPath })
export const adbLaunchPackage = (serial: string, packageName: string) =>
  desktopInvoke<string>('adb_launch_package', { serial, package: packageName })
export const adbUninstallPackage = (serial: string, packageName: string) =>
  desktopInvoke<string>('adb_uninstall_package', { serial, package: packageName })
export const adbCaptureScreenshot = (serial: string) => desktopInvoke<string>('adb_capture_screenshot', { serial })
export const adbRecordScreen = (serial: string, durationSecs: number) =>
  desktopInvoke<string | null>('adb_record_screen', { serial, durationSecs })
export const adbSetupReverse = (serial: string, port: number) => desktopInvoke<string>('adb_setup_reverse', { serial, port })
export const adbDumpRecentLogcat = (serial: string, lines?: number): Promise<string> =>
  desktopInvoke<string>('adb_dump_recent_logcat', { serial, lines: lines ?? null })
export const adbStartLogcat = (serial: string, preset: LogcatPreset, customFilter: string | null,
  onLines: (lines: AdbLogLine[]) => void) => desktopInvoke<void>('adb_start_logcat', {
    serial, preset, customFilter, ...(inTauri() ? { lines: new Channel(onLines) } : {}),
  })
export const adbStopLogcat = async () => { if (inTauri()) await invoke<void>('adb_stop_logcat') }
export const inspectOpenXrDiagnostics = async (): Promise<OpenXrDiagnostics> => inTauri()
  ? invoke('inspect_openxr_diagnostics')
  : { active: await inspectOpenXrRuntime(), candidates: [], layers: [], advice: [] }

export interface PatchApplyResult { backupId: string; appliedFiles: string[]; createdFiles: string[] }
function unityDeployArgs(rootPath: string, files: readonly DeployAssetFile[]) {
  return { rootPath, files: files.map(({ relativePath, bytes }) => ({ relativePath, bytes: Array.from(bytes) })) }
}
export const previewUnityDeploy = (rootPath: string, files: readonly DeployAssetFile[]) =>
  desktopInvoke<UnityDeployPlanItem[]>('preview_unity_deploy', unityDeployArgs(rootPath, files))
export const deployUnityAssets = (rootPath: string, files: readonly DeployAssetFile[]) =>
  desktopInvoke<PatchApplyResult>('deploy_unity_assets', unityDeployArgs(rootPath, files))
export const listUnityDeployBackups = (rootPath: string) =>
  desktopInvoke<string[]>('list_unity_deploy_backups', { rootPath })
export const rollbackUnityDeploy = (rootPath: string, backupId: string) =>
  desktopInvoke<string[]>('rollback_unity_deploy', { rootPath, backupId })

export const readProjectTextFile = (rootPath: string, relativePath: string) =>
  desktopInvoke<string | null>('read_project_text_file', { rootPath, relativePath })
export const applyProjectPatch = (rootPath: string, files: readonly ExportFile[], expected?: readonly (string | null)[]) =>
  desktopInvoke<PatchApplyResult>('apply_project_patch', { rootPath, files, expected })
export const listProjectPatchBackups = (rootPath: string) =>
  desktopInvoke<string[]>('list_project_patch_backups', { rootPath })
export const rollbackProjectPatch = (rootPath: string, backupId: string) =>
  desktopInvoke<string[]>('rollback_project_patch', { rootPath, backupId })

export async function exportProjectZip(name: string, files: readonly ExportFile[]) {
  return exportBinaryZip(name, files.map(({ relativePath, content }) => ({ relativePath, content })))
}

export async function exportGlbFile(defaultName: string, bytes: Uint8Array): Promise<string | null> {
  if (bytes.length < 4 || new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true) !== 0x46546c67)
    throw new Error('GLB ファイルのヘッダーが無効です。')
  if (inTauri()) return invoke<string | null>('save_glb_file', { defaultName, data: Array.from(bytes) })
  return download(defaultName, new Blob([new Uint8Array(bytes)], { type: 'model/gltf-binary' }))
}

export async function exportUnityPackage(defaultName: string, bytes: Uint8Array): Promise<string | null> {
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) {
    throw new Error('Unity Package の gzip ヘッダーが無効です')
  }
  const fileName = defaultName.replace(/\.unitypackage$/i, '') + '.unitypackage'
  if (inTauri()) return invoke<string | null>('save_unity_package', { defaultName: fileName, data: Array.from(bytes) })
  return download(fileName, new Blob([new Uint8Array(bytes)], { type: 'application/gzip' }))
}

export async function exportBinaryZip(name: string, files: readonly BinaryFile[]): Promise<string | null> {
  const data = new Uint8Array(zipBundle(files))
  return inTauri()
    ? invoke<string | null>('save_project_zip', { name, data: Array.from(data) })
    : download(name + '.zip', new Blob([data], { type: 'application/zip' }))
}

export interface PreviewServerInfo {
  running: boolean
  port: number
  localUrl: string
  lanUrl: string | null
  allowLan: boolean
  hasModel: boolean
}

export async function previewServerStart(html: string, model?: Blob, port = 0, allowLan = false) {
  if (!inTauri()) throw new Error('プレビュー配信はデスクトップ版で利用できます')
  if (model && model.size > 50_000_000) throw new Error('配信するモデルは 50 MB 以下にしてください。')
  return desktopInvoke<PreviewServerInfo>('preview_server_start', {
    html, modelBase64: model ? await blobBase64(model) : null, port, allowLan,
  })
}
export const previewServerStop = async () => { if (inTauri()) await invoke<void>('preview_server_stop') }
export const previewServerStatus = (): Promise<PreviewServerInfo> => inTauri()
  ? invoke('preview_server_status')
  : Promise.resolve({ running: false, port: 0, localUrl: '', lanUrl: null, allowLan: false, hasModel: false })

export interface WirelessAdbResult { endpoint: string; ip: string; port: number; message: string }
export interface QuestTuningRequest {
  refreshRate?: 72 | 80 | 90 | 120
  foveationLevel?: number
  cpuLevel?: number
  gpuLevel?: number
  textureWidth?: number
  textureHeight?: number
}
export interface DevicePerfSample {
  timestampMs: number
  fps: number | null
  frameMs: number | null
  memoryUsedMb: number | null
  memoryTotalMb: number | null
  batteryPercent: number | null
  temperatureC: number | null
}
export interface ApkInspectionReport {
  fileName: string
  fileSizeBytes: number
  uncompressedSizeBytes: number
  entryCount: number
  abis: string[]
  hasArm64: boolean
  hasArm32: boolean
  detectedEngines: string[]
  hasOpenXrLoader: boolean
  hasManifest: boolean
  categories: { nativeLibsBytes: number; assetsAndResBytes: number; dexBytes: number; otherBytes: number }
  largestEntries: { path: string; compressedBytes: number; uncompressedBytes: number }[]
  badging: {
    packageName: string
    versionName: string | null
    minSdkVersion: string | null
    targetSdkVersion: string | null
    permissions: string[]
  } | null
}
export const inspectApkArchive = (apkPath: string) => desktopInvoke<ApkInspectionReport>('inspect_apk_archive', { apkPath })

export interface ApkFileInfo { exists: boolean; sizeBytes: number; modifiedMs: number }
export interface DeployResult { installMessage: string; launchMessage: string | null }
export type ScrcpyStatus = AdbStatus
export interface ScrcpyPreset {
  mode: 'quest-left-eye' | 'quest-right-eye' | 'full'
  maxFps: 30 | 60 | 90
  bitRateMbps: number
}
export const adbEnableWireless = (serial: string, port?: number) =>
  desktopInvoke<WirelessAdbResult>('adb_enable_wireless', { serial, port: port ?? null })
export const adbDisconnectWireless = (endpoint: string) =>
  desktopInvoke<string>('adb_disconnect_wireless', { endpoint })
export const adbApplyQuestTuning = (serial: string, request: QuestTuningRequest) =>
  desktopInvoke<string[]>('adb_apply_quest_tuning', { serial, request })
export const adbSampleDevicePerf = (serial: string) =>
  desktopInvoke<DevicePerfSample>('adb_sample_device_perf', { serial })
export const adbInspectApk = (apkPath: string) => desktopInvoke<ApkFileInfo>('adb_inspect_apk', { apkPath })
export const adbDeployAndLaunch = (serial: string, apkPath: string, packageName?: string) =>
  desktopInvoke<DeployResult>('adb_deploy_and_launch', { serial, apkPath, packageName: packageName ?? null })
export const detectScrcpy = (): Promise<ScrcpyStatus> => inTauri()
  ? invoke('detect_scrcpy') : Promise.resolve({ available: false, path: null, version: null })
export const launchScrcpy = (serial: string, preset: ScrcpyPreset) =>
  desktopInvoke<string>('launch_scrcpy', { serial, preset })
export const stopScrcpy = async () => { if (inTauri()) await invoke<void>('stop_scrcpy') }

export interface UnityQuestFile { relativePath: string; bytes: number }
export interface UnityQuestTexture extends UnityQuestFile {
  maxTextureSize: number
  textureCompression: number | null
  mipmapEnabled: boolean | null
  androidOverridden: boolean
  androidMaxTextureSize: number | null
}
export interface UnityQuestMaterial {
  relativePath: string
  name: string
  shaderName: string
  incompatible: boolean
  unverified: boolean
}
export interface UnityQuestAnimator {
  relativePath: string
  name: string
  layerCount: number
  stateCount: number
  anyStateTransitionCount: number
  writeDefaultsOn: number
  writeDefaultsOff: number
  parameterCount: number
  partial: boolean
}
export interface UnityQuestPrefab {
  relativePath: string
  name: string
  hasAvatarDescriptor: boolean
  physBoneCount: number
  skinnedMeshCount: number
  meshRendererCount: number
  lightCount: number
  particleSystemCount: number
  partial: boolean
}
export interface UnityQuestAuditScan {
  truncated: boolean
  entriesScanned: number
  textures: UnityQuestTexture[]
  materials: UnityQuestMaterial[]
  audio: UnityQuestFile[]
  meshes: UnityQuestFile[]
  animators?: UnityQuestAnimator[]
  prefabs?: UnityQuestPrefab[]
}
export const scanUnityQuestAudit = (rootPath: string): Promise<UnityQuestAuditScan> =>
  desktopInvoke<UnityQuestAuditScan>('scan_unity_quest_audit', { rootPath })
