import type { AdbDevice, AdbLogLine } from '@/lib/tauriBridge'

export function deviceState(state: string) {
  switch (state) {
    case 'device': return '接続済み'
    case 'offline': return 'オフライン'
    case 'unauthorized': return '端末で USB デバッグを許可してください'
    case 'no': return 'USB のアクセス権限を確認してください'
    default: return state
  }
}

export function metrics(d: AdbDevice) {
  return [
    ['バッテリー', d.battery == null ? '不明' : d.battery + '%'],
    ['バッテリー温度', d.temperature == null ? '不明' : d.temperature.toFixed(1) + ' ℃'],
    ['解像度', d.resolution?.replace('x', ' × ') ?? '不明'],
    ['Android API', d.api == null ? '不明' : String(d.api)],
  ]
}

export function filterText(values: string[], query: string) {
  const keyword = query.trim().toLowerCase()
  return keyword ? values.filter(value => value.toLowerCase().includes(keyword)) : values
}

export function appendLogs(previous: string[], lines: AdbLogLine[]) {
  return previous.concat(lines.map(line => line.text)).slice(-3000)
}
