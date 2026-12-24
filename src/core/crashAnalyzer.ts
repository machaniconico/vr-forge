export type CrashCategory = 'native' | 'java' | 'anr' | 'oom' | 'openxr' | 'gpu-watchdog' | 'unknown'
export type CrashSeverity = 'critical' | 'high' | 'medium' | 'info'
export type CrashEngine = 'unity' | 'unreal' | 'godot' | 'openxr' | 'android' | 'unknown'
export type CrashStatus = 'clean' | 'warnings' | 'crashed'

export interface CrashFinding {
  id: string
  category: CrashCategory
  severity: CrashSeverity
  title: string
  summary: string
  lineNumber: number
  matchedLine: string
  snippet: string[]
  hints: string[]
}

export interface CrashAnalysis {
  status: CrashStatus
  engine: CrashEngine
  lineCount: number
  findings: CrashFinding[]
}

export const crashCategoryLabels: Record<CrashCategory, string> = {
  native: 'Native', java: 'Java / Kotlin', anr: 'ANR', oom: 'OOM',
  openxr: 'OpenXR', 'gpu-watchdog': 'GPU / Watchdog', unknown: '未分類',
}
export const crashSeverityLabels: Record<CrashSeverity, string> = {
  critical: '重大', high: '高', medium: '中', info: '情報',
}
export const crashStatusLabels: Record<CrashStatus, string> = {
  crashed: 'クラッシュ検出', warnings: '警告あり', clean: '異常なし',
}
export const crashEngineLabels: Record<CrashEngine, string> = {
  unity: 'Unity', unreal: 'Unreal', godot: 'Godot', openxr: 'OpenXR', android: 'Android', unknown: '不明',
}

type FindingDetails = Pick<CrashFinding, 'severity' | 'title' | 'summary' | 'hints'>
type Rule = FindingDetails & { category: CrashCategory; pattern: RegExp }

const rules: Rule[] = [
  {
    category: 'native', severity: 'critical', pattern: /\b(?:SIGSEGV|SIGABRT|SIGBUS|Fatal signal)\b/i,
    title: 'ネイティブクラッシュ', summary: 'プロセスを終了させるシグナルを検出しました。',
    hints: ['同じビルドと ABI のデバッグシンボルでスタックをシンボル化し、先頭のアプリ側フレームを確認する。'],
  },
  {
    category: 'native', severity: 'info', pattern: /\bbacktrace:/i,
    title: 'ネイティブバックトレース', summary: 'ネイティブのスタック出力を検出しました。',
    hints: ['直前のシグナルや abort message と照合し、スタック先頭のフレームを確認する。'],
  },
  {
    category: 'java', severity: 'high',
    pattern: /\b(?:FATAL EXCEPTION\b|(?:NullPointer|IllegalState|IllegalArgument|IndexOutOfBounds|ClassNotFound|Security|Runtime)Exception\b|NoClassDefFoundError\b|UnsatisfiedLinkError\b)/,
    title: 'Java / Kotlin 例外', summary: '致命的な例外、またはアプリ実行時の例外を検出しました。',
    hints: ['最初のアプリ側フレームと Caused by を確認する。難読化したビルドでは対応する mapping ファイルを使う。'],
  },
  {
    category: 'anr', severity: 'high', pattern: /\b(?:ANR in |Input dispatching timed out|Application Not Responding\b)/i,
    title: 'アプリケーション応答停止', summary: '入力の処理やアプリの応答がタイムアウトした可能性があります。',
    hints: ['ANR トレースのメインスレッドを確認し、同期 I/O、ロック待ち、長時間の処理を調べる。'],
  },
  {
    category: 'oom', severity: 'high', pattern: /\b(?:OutOfMemoryError|Killed process)\b/i,
    title: 'メモリ不足またはプロセス終了', summary: 'メモリ確保の失敗、または OS によるプロセス終了を示す行です。',
    hints: ['同じ時刻のメモリ使用量を確認し、テクスチャ、ヒープ、シーン切替時のピークを調べる。'],
  },
  {
    category: 'oom', severity: 'medium', pattern: /\b(?:lowmemorykiller|lmkd?)\b/i,
    title: '低メモリ監視ログ', summary: 'Android の低メモリ監視に関する出力を検出しました。',
    hints: ['終了されたプロセス名を確認し、対象アプリのメモリ使用量と照合する。'],
  },
  {
    category: 'gpu-watchdog', severity: 'medium', pattern: /\b(?:Adreno|kgsl|GPU hang|thermal|watchdog)\b/i,
    title: 'GPU・Watchdog・温度の診断ログ', summary: 'GPU ドライバー、応答監視、または温度管理に関する出力です。',
    hints: ['同時刻の GPU フレーム時間と温度を確認し、描画負荷を下げて再現性を比較する。'],
  },
]

const openXrHints: Readonly<Record<string, string>> = {
  XR_ERROR_FORM_FACTOR_UNAVAILABLE: '対応するフォームファクターが一時的に利用できません。ヘッドセットの接続・起動状態を確認してから xrGetSystem を再試行する。',
  XR_ERROR_SESSION_LOST: 'XR セッションが失われました。セッション状態と直前の切断・スリープを確認し、既存リソースを解放してセッションを再作成する。',
  XR_ERROR_RUNTIME_FAILURE: 'ランタイム内部で処理が失敗しました。直前の API 呼び出しとランタイム・GPU ドライバーのログを確認する。',
  XR_ERROR_INSTANCE_LOST: 'XR インスタンスが失われました。ランタイムの再起動や切断を確認し、インスタンスから作り直す。',
  XR_ERROR_LIMIT_REACHED: 'ランタイムのリソース上限に達しました。セッションやスワップチェーンの生成数と破棄漏れを調べる。',
  XR_ERROR_VALIDATION_FAILURE: 'API の入力が検証に失敗しました。検証レイヤーを有効にし、構造体の type・next、ハンドル、呼び出し順を確認する。',
  XR_ERROR_SYSTEM_INVALID: 'システム ID が無効です。同じ生存中のインスタンスで xrGetSystem が返した ID を使用する。',
}

const appEngines = [
  ['unity', /^Unity$/i, /lib(?:il2cpp|unity)\.so\b|\bUnityPlayer(?:Activity)?\b/i],
  ['unreal', /^(?:UE|UE4|UE5|Unreal)$/i, /lib(?:Unreal|UE4)\.so\b|\bUE4\b/i],
  ['godot', /^Godot$/i, /libgodot_android\.so\b|\bGodot\b/i],
] as const

// Logcat time and threadtime headers, plus level/tag lines without timestamps.
const logcatHeader = /^\s*(?:(?:\d{4}-)?\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\.\d+\s+(?:\d+\s+\d+\s+)?)?([VDIWEF])(?:\/|[ \t]+)([^\s:(]+)(?:[ \t]*\([ \t]*\d+[ \t]*\))?[ \t]*:/

export function decodeLogBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  return new TextDecoder('utf-8').decode(bytes)
}

export function analyzeCrashLog(rawLog: string): CrashAnalysis {
  const lines = rawLog.split(/\r\n|\n|\r/)
  if (lines.at(-1) === '') lines.pop()
  const findings: CrashFinding[] = []
  let appEngine: CrashEngine = 'unknown'
  let runtime: CrashEngine = 'unknown'
  let status: CrashStatus = 'clean'
  let hasContent = false

  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue
    hasContent = true
    const [header = '', level, tag = ''] = logcatHeader.exec(line) ?? []
    if (appEngine === 'unknown') {
      appEngine = appEngines.find(([, tagPattern, linePattern]) => tagPattern.test(tag) || linePattern.test(line))?.[0] ?? 'unknown'
    }
    if (runtime !== 'openxr' && (/^OpenXR$/i.test(tag) || /libopenxr_loader\.so\b|\bXR_ERROR_/.test(line))) runtime = 'openxr'
    else if (runtime === 'unknown' && /\b(?:Android|AndroidRuntime|ActivityManager|logcat|lmkd)\b/i.test(line)) runtime = 'android'

    // Keep frames in snippets and engine detection, even when class names match a rule.
    if (/^\s*at\s+[\w.$<>-]+\.[\w$<>-]+\(/.test(line.slice(header.length))) continue

    const lineStart = findings.length
    const add = (category: CrashCategory, { severity, title, summary, hints }: FindingDetails) => {
      findings.push({
        id: `crash-${index + 1}-${findings.length - lineStart + 1}`, category, severity, title, summary,
        lineNumber: index + 1, matchedLine: line, snippet: lines.slice(Math.max(0, index - 2), index + 5), hints,
      })
      if (severity === 'critical' || severity === 'high') status = 'crashed'
      else if (status === 'clean') status = 'warnings'
    }

    const matchedCategories = new Set<CrashCategory>()
    const nonFatalWarning = /^[VDIW]$/.test(level) && !/\bFATAL EXCEPTION\b/.test(line)
    for (const rule of rules) {
      if (matchedCategories.has(rule.category) || !rule.pattern.test(line)) continue
      matchedCategories.add(rule.category)
      const exception = rule.category === 'java' ||
        (rule.category === 'oom' && /\bOutOfMemoryError\b/i.test(line) && !/\bKilled process\b/i.test(line))
      add(rule.category, nonFatalWarning && exception ? { ...rule, severity: 'medium' } : rule)
    }

    const xrCodes = new Set(Array.from(line.matchAll(/\bXR_ERROR_[A-Z0-9_]+\b/g), match => match[0]))
    for (const code of xrCodes) {
      add('openxr', {
        severity: code === 'XR_ERROR_SESSION_LOST' || code === 'XR_ERROR_INSTANCE_LOST' ? 'high' : 'medium',
        title: code, summary: 'OpenXR のエラーコードを検出しました。',
        hints: [openXrHints[code] ?? 'エラーが返った OpenXR API と、その直前のランタイムログを確認する。'],
      })
    }

    if (findings.length !== lineStart || /[:\s]#\d+\s+pc\b/.test(line)) continue
    if (/\bAndroidRuntime\b/.test(line)) {
      add('java', {
        severity: 'info', title: 'AndroidRuntime 出力', summary: 'Android ランタイムの診断行を検出しました。',
        hints: ['同じ PID の FATAL EXCEPTION と Caused by を探す。'],
      })
      continue
    }
    if (level === 'E' || level === 'F' || /\b(?:ERROR|FATAL)\s*:|(?:^|\s)[EF]\s+[\w.-]+\s*:/.test(line)) {
      add('unknown', {
        severity: 'medium', title: '未分類のエラー', summary: 'エラーレベルのログを検出しました。',
        hints: ['同じ時刻・プロセスの前後のログを確認し、再現操作との対応を記録する。'],
      })
    }
  }

  return { status, engine: appEngine === 'unknown' ? runtime : appEngine, findings, lineCount: hasContent ? lines.length : 0 }
}

export function redactSensitiveLog(text: string): string {
  return text
    .replace(/("[a-z0-9_.-]*serial(?:[ _-]?(?:no|number))?"[ \t]*:[ \t]*")(?:[^"\\\r\n]|\\[^\r\n])+"/gi, '$1<REDACTED_SERIAL>"')
    .replace(/(\[ro\.[\w.-]*serialno\][ \t]*:[ \t]*\[)[^\]\r\n]+(?=\])/gi, '$1<REDACTED_SERIAL>')
    .replace(/(\b\w*serial(?:[ _-]?(?:no|number))?[ \t]*[=:][ \t]*)(?:"[^"\r\n]+"|'[^'\r\n]+'|[\w.:-]+)/gi, '$1<REDACTED_SERIAL>')
    // Windows profiles (including WSL mounts) allow spaces. Only consume internal apostrophes.
    .replace(/((?:\b[a-z]:[\\/]+|\/mnt\/[a-z]\/)Users[\\/]+)[^\\/\r\n"'<>|:]+(?:'[^\\/\s"'<>|:][^\\/\r\n"'<>|:]*)*/gi, '$1<REDACTED_USER>')
    .replace(/(\/(?:Users|home)\/)[^/\\\s"'<>:]+(?:'[^/\\\s"'<>:]+)*/g, '$1<REDACTED_USER>')
    .replace(/(?<![\w.!#$%*+^`{|}~-])[\w.!#$%*+^`{|}~-][\w.!#$%'*+^`{|}~-]{0,63}@([a-z0-9.-]{1,253}\.[a-z]{2,63})\b/gi, (match, domain: string) =>
      /^\d+\.\d/.test(domain) || /\.so$/i.test(domain) ? match : '<REDACTED_EMAIL>')
    .replace(/(?<![\d.])(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?!\d|\.\d)/g, address =>
      address.split('.').every(octet => Number(octet) <= 255) ? '<REDACTED_IP>' : address)
}

export function buildCrashReportMarkdown(
  analysis: CrashAnalysis,
  { deviceName, appVersion, notes, redact = true }: { deviceName?: string; appVersion?: string; notes?: string; redact?: boolean },
): string {
  const sanitize = (text: string) => redact ? redactSensitiveLog(text) : text
  // Raw log and user input stay in indented code blocks even if they contain backticks or HTML.
  const codeBlock = (text: string) => sanitize(text).split(/\r\n|\n|\r/).map(line => '    ' + line).join('\n')
  const { findings, status, engine, lineCount } = analysis
  const severityOrder: Record<CrashSeverity, number> = { critical: 0, high: 1, medium: 2, info: 3 }
  const selected = [...findings].sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || a.lineNumber - b.lineNumber).slice(0, 50)
  const checklist = new Set<string>()
  const events = selected.map(finding => {
    for (const hint of finding.hints) checklist.add(hint)
    return `- ${finding.lineNumber} 行目 · ${crashCategoryLabels[finding.category]} · ${crashSeverityLabels[finding.severity]} · ${finding.title}\n  ${finding.summary}`
  })

  return [
    '# 実機クラッシュ再現レポート',
    '## 環境',
    `端末\n\n${codeBlock(deviceName?.trim() || '未記入')}\n\nアプリ版\n\n${codeBlock(appVersion?.trim() || '未記入')}\n\n推定エンジン / ランタイム · ${crashEngineLabels[engine]}`,
    '## 要約',
    `- 判定 · ${crashStatusLabels[status]}\n- 解析した行数 · ${lineCount}\n- 検出イベント · ${findings.length} 件`,
    '## 再現手順・メモ',
    codeBlock(notes?.trim() || '再現手順、期待結果、実際の結果を記入してください。'),
    '## 検出イベント',
    events.join('\n') || '検出イベントはありません。',
    ...(findings.length > selected.length ? [`他 ${findings.length - selected.length} 件の検出イベントを省略しました`] : []),
    '## 抜粋スタックトレース',
    selected.map(finding => `### ${finding.lineNumber} 行目 · ${finding.title}\n\n${codeBlock(finding.snippet.join('\n'))}`).join('\n\n') || '抜粋はありません。',
    '## 対処チェックリスト',
    [...checklist].map(hint => '- [ ] ' + hint).join('\n') || '- [ ] 再現時の時刻と操作を記録し、その前後のログを取得する。',
  ].join('\n\n') + '\n'
}

export const CRASH_SAMPLES = [
  {
    id: 'unity-native', label: 'Unity Native SIGSEGV',
    log: `12-01 10:08:18.400 I Unity   : Loading scene Main
12-01 10:08:18.481 F libc    : Fatal signal 11 (SIGSEGV), code 1 (SEGV_MAPERR), fault addr 0x8 in tid 6421 (UnityMain)
12-01 10:08:18.552 F DEBUG   : backtrace:
12-01 10:08:18.552 F DEBUG   :     #00 pc 0000000000248aa0  /data/app/com.example.xr/lib/arm64/libil2cpp.so
12-01 10:08:18.552 F DEBUG   :     #01 pc 00000000002ae110  /data/app/com.example.xr/lib/arm64/libunity.so`,
  },
  {
    id: 'openxr-session', label: 'OpenXR Session Lost',
    log: `12-01 11:21:05.042 I OpenXR  : Loaded libopenxr_loader.so
12-01 11:21:05.116 I OpenXR  : XR_SESSION_STATE_FOCUSED
12-01 11:21:06.205 E OpenXR  : xrWaitFrame returned XR_ERROR_SESSION_LOST
12-01 11:21:06.208 E OpenXR  : xrEndFrame returned XR_ERROR_VALIDATION_FAILURE`,
  },
  {
    id: 'quest-anr-oom', label: 'Quest ANR + OOM',
    log: `12-01 12:04:04.100 I ActivityManager: Start proc 6510:com.example.quest/u0a116
12-01 12:04:10.045 E ActivityManager: ANR in com.example.quest
12-01 12:04:10.045 E ActivityManager: Reason: Input dispatching timed out
12-01 12:04:11.850 E AndroidRuntime: java.lang.OutOfMemoryError: Failed to allocate a 16777216 byte allocation
12-01 12:04:12.077 I lmkd: Killed process 6510 (com.example.quest) to free memory`,
  },
] as const
