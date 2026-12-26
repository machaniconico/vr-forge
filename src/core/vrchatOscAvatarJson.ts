import type { VrchatOscAvatar, VrchatOscEndpoint } from '../lib/tauriBridge'
import { buildOscControlPayload, type OscGimmickPad, type OscGimmickPayload } from './vrchatOscPad'

export const MAX_AVATAR_JSON_BYTES = 2 * 1024 * 1024

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw Error('JSON の形式が正しくありません。')
  }
}

function endpoint(value: unknown): VrchatOscEndpoint | null {
  return record(value) && typeof value.address === 'string' && typeof value.type === 'string'
    ? { address: value.address, type: value.type } : null
}

export function parseVrchatOscAvatarJson(rawText: string) {
  if (rawText.length > MAX_AVATAR_JSON_BYTES || new TextEncoder().encode(rawText).length > MAX_AVATAR_JSON_BYTES)
    throw Error('アバター JSON が 2 MiB を超えています。')
  const data = readJson(rawText)
  if (!record(data)) throw Error('アバター JSON のルートはオブジェクトで指定してください。')
  if (!Array.isArray(data.parameters)) throw Error('parameters 配列が必要です。')
  if (typeof data.id !== 'string' || typeof data.name !== 'string')
    throw Error('アバターの id と name は文字列で指定してください。')
  const avatar: VrchatOscAvatar = {
    id: data.id, name: data.name,
    parameters: data.parameters.map(item => ({
      name: typeof item?.name === 'string' ? item.name : '',
      input: endpoint(item?.input), output: endpoint(item?.output),
    })),
  }
  return { avatar, ...buildOscPadFromVrchatAvatar(avatar) }
}

export function buildOscPadFromVrchatAvatar(avatar: VrchatOscAvatar) {
  const pad: OscGimmickPad = { avatarName: avatar.name || avatar.id, controls: [] }
  const names = new Set<string>()
  const addresses = new Set<string>()
  let duplicates = 0
  for (const { name, input } of avatar.parameters) {
    if (!name.trim() || !input?.address.startsWith('/')) continue
    const { type, address } = input
    if (type !== 'Bool' && type !== 'Int' && type !== 'Float') continue
    // Snapshot values are keyed by address, so keep the first usable binding.
    if (names.has(name) || addresses.has(address)) {
      duplicates++
      continue
    }
    names.add(name)
    addresses.add(address)
    pad.controls.push({
      id: name, menuLabel: name, paramName: name, address, paramType: type,
      kind: type === 'Bool' ? 'toggle' : type === 'Int' ? 'outfit-swap' : 'radial',
      optionCount: type === 'Int' ? 256 : 2, defaultValue: 0, value: 0, synced: false,
    })
  }
  const skippedCount = avatar.parameters.length - pad.controls.length
  const warnings: string[] = []
  if (skippedCount > duplicates) warnings.push('名前または対応する入力がない項目 ' + (skippedCount - duplicates) + ' 件')
  if (duplicates) warnings.push('名前またはアドレスの重複 ' + duplicates + ' 件')
  return { pad, skippedCount, warnings }
}

export const SAMPLE_VRCHAT_OSC_AVATAR_JSON = JSON.stringify({
  id: 'avtr_d6a87172-608d-4824-8195-8431cdb4d927', name: 'VR Forge / Hikari',
  parameters: [
    ['Jacket', 'Bool'], ['Glasses', 'Bool'], ['EarTwitch', 'Bool'],
    ['Outfit', 'Int'], ['ExpressionLock', 'Int'],
    ['GlowStrength', 'Float'], ['HueShift', 'Float'], ['VoicePitch', 'Float'],
  ].map(([name, type]) => {
    const endpoint = { address: '/avatar/parameters/' + name, type }
    return { name, input: endpoint, output: endpoint }
  }),
}, null, 2)

export interface OscPadSnapshot {
  id: string
  name: string
  avatarName: string
  createdAt: number
  values: Record<string, number>
}

export function captureOscSnapshot(name: string, pad: OscGimmickPad): OscPadSnapshot {
  if (!name.trim()) throw Error('プリセット名を入力してください。')
  return {
    id: crypto.randomUUID(), name: name.trim(), avatarName: pad.avatarName, createdAt: Date.now(),
    values: Object.fromEntries(pad.controls.map(control => [control.address, control.value])),
  }
}

export function applyOscSnapshot(pad: OscGimmickPad, snapshot: OscPadSnapshot) {
  const missing = new Set(Object.keys(snapshot.values))
  const payloads: OscGimmickPayload[] = []
  const controls = pad.controls.map(control => {
    if (!missing.delete(control.address)) return control
    const { nextValue, payload } = buildOscControlPayload(control, snapshot.values[control.address])
    payloads.push(payload)
    return { ...control, value: nextValue }
  })
  return { pad: { ...pad, controls }, payloads, appliedCount: payloads.length, missingAddresses: [...missing] }
}

export function serializeOscSnapshots(snapshots: readonly OscPadSnapshot[]) {
  return JSON.stringify(snapshots, null, 2)
}

export function parseOscSnapshotsJson(rawText: string): OscPadSnapshot[] {
  const data = readJson(rawText)
  if (!Array.isArray(data)) throw Error('プリセットの配列が必要です。')
  const ids = new Set<string>()
  return data.map(item => {
    if (!record(item) || Object.keys(item).some(key => !['id', 'name', 'avatarName', 'createdAt', 'values'].includes(key))
      || typeof item.id !== 'string' || !item.id.trim() || ids.has(item.id)
      || typeof item.name !== 'string' || !item.name.trim() || typeof item.avatarName !== 'string'
      || typeof item.createdAt !== 'number' || !Number.isFinite(item.createdAt) || !record(item.values))
      throw Error('プリセットの形式が不正か、ID が重複しています。')
    ids.add(item.id)
    const values: Record<string, number> = {}
    for (const [address, value] of Object.entries(item.values)) {
      if (!address.startsWith('/') || typeof value !== 'number' || !Number.isFinite(value))
        throw Error('プリセットの OSC アドレスまたは値が不正です。')
      values[address] = value
    }
    return { id: item.id, name: item.name, avatarName: item.avatarName, createdAt: item.createdAt, values }
  })
}
