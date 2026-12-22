export function formatTimestamp(value?: string) {
  const date = new Date(value ?? '')
  if (!Number.isFinite(date.getTime())) return '日時不明'
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-') +
    ' ' +
    pad(date.getHours()) +
    ':' +
    pad(date.getMinutes())
  )
}

export function errorMessage(error: unknown, fallback = '処理に失敗しました') {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (error instanceof SyntaxError || /Unexpected token|JSON.parse|unexpected end of JSON/i.test(raw))
    return 'JSON の形式が正しくありません。'
  if (/quota|容量不足/i.test(raw)) return '保存容量が不足しています。'
  if (/permission denied|access denied/i.test(raw)) return 'アクセス権限がありません。'
  if (/address already in use/i.test(raw)) return '指定したポートは使用中です。'
  const first = raw
    .replace(/^(\w*Error:\s*)+/, '')
    .split(/[。\n]/)[0]
    .trim()
  return (/[ぁ-んァ-ン一-龯]/.test(first) ? first : fallback) + '。'
}

export function formatBytes(value: number) {
  const format = (n: number) => n.toLocaleString('ja-JP', { maximumFractionDigits: 2 })
  return value < 1024 ? format(value) + ' B' :
    value < 1024 ** 2 ? format(value / 1024) + ' KiB' : format(value / 1024 ** 2) + ' MiB'
}
