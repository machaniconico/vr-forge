import { invoke, isTauri } from '@tauri-apps/api/core'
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

export async function oscSend(request: OscSendRequest): Promise<void> {
  if (!inTauri()) throw noUdp()
  await invoke('osc_send', { ...request })
}
export async function oscStartListener(port: number): Promise<void> {
  if (!inTauri()) throw noUdp()
  await invoke('osc_start_listener', { port })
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

function download(name: string, blob: Blob) {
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

export function zipBundle(files: readonly BundleFile[]) {
  const payload: Record<string, Uint8Array> = Object.create(null)
  for (const file of files) {
    const path = file.relativePath.replace(/\\/g, '/')
    if (/[:\u0000]/.test(path) || path.split('/').some((part) => !part || part === '..' || /[. ]$/.test(part)) ||
      Object.hasOwn(payload, path)) throw new Error(`無効または重複したバンドルパス ${path}`)
    payload[path] = file.isBase64 ? Uint8Array.from(atob(file.content), (char) => char.charCodeAt(0)) : strToU8(file.content)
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

export async function aiChat(req: AiChatRequest): Promise<AiChatResponse> {
  if (inTauri()) return invoke('ai_chat', { req })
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
  const result = await readJson(openAiPath(httpBase(req.baseUrl), 'chat/completions'), AbortSignal.timeout(60_000), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages: req.messages, stream: false }),
  })
  const choices = field(result, 'choices')
  const content = Array.isArray(choices) ? field(field(choices[0], 'message'), 'content') : undefined
  if (typeof content !== 'string' || !content.trim()) throw new Error('AI 応答に本文がありません')
  return { provider: req.provider, model, content: normalizeDashes(content) }
}
