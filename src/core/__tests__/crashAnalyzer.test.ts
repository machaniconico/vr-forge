import { describe, expect, it } from 'vitest'
import { analyzeCrashLog, buildCrashReportMarkdown, CRASH_SAMPLES, decodeLogBytes, redactSensitiveLog } from '../crashAnalyzer'

describe('analyzeCrashLog', () => {
  it('detects a Unity native signal and keeps its physical line number and stack context', () => {
    const analysis = analyzeCrashLog(CRASH_SAMPLES[0].log.replaceAll('\n', '\r\n') + '\r\n')
    expect(analysis).toMatchObject({ engine: 'unity', status: 'crashed', lineCount: 5 })
    expect(analysis.findings).toHaveLength(2)
    expect(analysis.findings[0]).toMatchObject({ category: 'native', severity: 'critical', lineNumber: 2 })
    expect(analysis.findings[0].matchedLine).toContain('SIGSEGV')
    expect(analysis.findings[0].snippet.join('\n')).toContain('libil2cpp.so')
    expect(analysis.findings[1]).toMatchObject({ category: 'native', severity: 'info', lineNumber: 3 })
  })

  it('explains both OpenXR errors in the sample', () => {
    const analysis = analyzeCrashLog(CRASH_SAMPLES[1].log)
    expect(analysis).toMatchObject({ engine: 'openxr', status: 'crashed' })
    expect(analysis.findings).toMatchObject([
      { category: 'openxr', title: 'XR_ERROR_SESSION_LOST', hints: [expect.stringContaining('セッションを再作成')] },
      { category: 'openxr', title: 'XR_ERROR_VALIDATION_FAILURE', hints: [expect.stringContaining('検証レイヤー')] },
    ])
  })

  it('keeps distinct OpenXR codes on the same line and explains unknown codes', () => {
    const codes = [
      'XR_ERROR_FORM_FACTOR_UNAVAILABLE', 'XR_ERROR_RUNTIME_FAILURE', 'XR_ERROR_INSTANCE_LOST',
      'XR_ERROR_LIMIT_REACHED', 'XR_ERROR_SYSTEM_INVALID', 'XR_ERROR_FUTURE_EXTENSION',
    ]
    const analysis = analyzeCrashLog([...codes, codes[0]].join(' '))
    expect(analysis.findings.map(finding => finding.title)).toEqual(codes)
    expect(new Set(analysis.findings.map(finding => finding.id)).size).toBe(codes.length)
    expect(analysis.findings.map(finding => finding.hints[0])).toEqual([
      expect.stringContaining('xrGetSystem'), expect.stringContaining('GPU ドライバー'),
      expect.stringContaining('インスタンスから作り直す'), expect.stringContaining('リソース上限'),
      expect.stringContaining('システム ID'), expect.stringContaining('エラーが返った OpenXR API'),
    ])
  })

  it('reports both ANR and OOM in the Quest sample', () => {
    const analysis = analyzeCrashLog(CRASH_SAMPLES[2].log)
    expect(analysis).toMatchObject({ engine: 'android', status: 'crashed' })
    expect(analysis.findings.map(finding => finding.category)).toEqual(['anr', 'anr', 'oom', 'oom'])
  })

  it('detects a Java exception and its Android runtime', () => {
    const analysis = analyzeCrashLog('E AndroidRuntime: FATAL EXCEPTION: main\nE AndroidRuntime: java.lang.NullPointerException\nE AndroidRuntime:   at com.example.App.run(App.java:30)')
    expect(analysis).toMatchObject({ engine: 'android', status: 'crashed' })
    expect(analysis.findings.map(finding => finding.category)).toEqual(['java', 'java'])
    expect(analysis.findings[1].snippet.join('\n')).toContain('App.java:30')
  })

  it.each([
    ['12-01 10:00:00.000 E/Unity   ( 123): NullReferenceException', 'unity'],
    ['E/Godot( 99): Script failed', 'godot'],
    ['E/UE( 99): Operation failed', 'unreal'],
    ['E/OpenXR( 99): Runtime unavailable', 'openxr'],
  ])('detects the engine and error in %s', (line, engine) => {
    const analysis = analyzeCrashLog(line)
    expect(analysis.engine).toBe(engine)
    expect(analysis.status).not.toBe('clean')
    expect(analysis.findings.length).toBeGreaterThan(0)
  })

  it.each([
    'W/System.err( 1): java.lang.SecurityException: denied',
    '12-01 10:00:00.000 123 456 W System.err: java.lang.SecurityException: denied',
    'W System.err: java.lang.OutOfMemoryError: caught',
  ])('treats a warning-level exception as a warning in %s', line => {
    const analysis = analyzeCrashLog(line)
    expect(analysis.status).toBe('warnings')
    expect(analysis.findings).toMatchObject([{ severity: 'medium' }])
  })

  it('still detects a fatal exception on a warning-level line', () => {
    const analysis = analyzeCrashLog('W/System.err( 1): FATAL EXCEPTION: main')
    expect(analysis.status).toBe('crashed')
    expect(analysis.findings).toMatchObject([{ category: 'java', severity: 'high' }])
  })

  it('classifies GPU watchdog and thermal messages as warnings', () => {
    const analysis = analyzeCrashLog('kgsl: Adreno GPU hang\nthermal watchdog tripped')
    expect(analysis.status).toBe('warnings')
    expect(analysis.findings.map(finding => finding.category)).toEqual(['gpu-watchdog', 'gpu-watchdog'])
  })

  it.each([
    ['libUnreal.so', 'unreal'], ['libUE4.so', 'unreal'], ['UE4', 'unreal'],
    ['libgodot_android.so', 'godot'], ['Godot', 'godot'], ['UnityPlayer', 'unity'],
  ])('prefers %s over the OpenXR runtime when both are visible', (marker, engine) => {
    expect(analyzeCrashLog('XR_ERROR_VALIDATION_FAILURE\n' + marker)).toMatchObject({ engine, status: 'warnings' })
  })

  it('handles clean, empty and whitespace-only logs', () => {
    expect(analyzeCrashLog('I VrApp: Frame submitted')).toMatchObject({ status: 'clean', findings: [], lineCount: 1 })
    for (const text of ['', '\r\n \t\n']) {
      expect(analyzeCrashLog(text)).toEqual({ status: 'clean', findings: [], engine: 'unknown', lineCount: 0 })
    }
  })

  it('marks an unclassified error as a warning and scans through a large log', () => {
    const analysis = analyzeCrashLog('I VrApp: Frame submitted\n'.repeat(25_000) + 'E VrApp: Unexpected result')
    expect(analysis).toMatchObject({ status: 'warnings', lineCount: 25_001 })
    expect(analysis.findings).toMatchObject([{ category: 'unknown', lineNumber: 25_001 }])
  })
})

describe('decodeLogBytes', () => {
  it.each([
    ['UTF-16LE with BOM', [0xff, 0xfe], (byte: number) => [byte, 0]],
    ['UTF-16BE with BOM', [0xfe, 0xff], (byte: number) => [0, byte]],
    ['UTF-8 with BOM', [0xef, 0xbb, 0xbf], (byte: number) => [byte]],
    ['UTF-8 without BOM', [], (byte: number) => [byte]],
  ] as const)('decodes a crash log in %s', (_encoding, bom, encodeByte) => {
    const log = 'Fatal signal 11'
    const bytes = Uint8Array.from([...bom, ...Array.from(log).flatMap(char => encodeByte(char.charCodeAt(0)))])
    const decoded = decodeLogBytes(bytes)
    expect(decoded).toBe(log)
    expect(analyzeCrashLog(decoded).status).toBe('crashed')
  })
})

describe('Sonnet R5 regressions', () => {
  it.each(['mSerialNumber=1WMHH000X', 'headset_serial=1WMHH000X', '{"headset_serial":"1WMHH000X"}'])('redacts %s', input => {
    expect(redactSensitiveLog(input)).toBe(input.replace('1WMHH000X', '<REDACTED_SERIAL>'))
  })

  it('limits events and traces to the 50 highest priority findings', () => {
    const analysis = analyzeCrashLog('SIGSEGV')
    const base = analysis.findings[0]
    analysis.findings = Array.from({ length: 60 }, (_, i) => ({ ...base, severity: i < 10 ? 'info' : 'critical', lineNumber: 60 - i, title: `event-${i}`, snippet: [`trace-${i}`] }))
    const report = buildCrashReportMarkdown(analysis, {})
    const [events, traces] = report.split('## 検出イベント')[1].split('## 抜粋スタックトレース')
    expect(events.match(/^- \d+ 行目/gm)).toHaveLength(50)
    expect(traces.match(/^### \d+ 行目/gm)).toHaveLength(50)
    expect(events).toContain('他 10 件の検出イベントを省略しました')
    expect(events.indexOf('event-59')).toBeLessThan(events.indexOf('event-10'))
    expect(report).not.toContain('event-0')
    expect(report).not.toContain('trace-0')
  })
})

describe('crash report privacy', () => {
  it.each([
    ['ANDROID_SERIAL=1WMHH000X', 'ANDROID_SERIAL=<REDACTED_SERIAL>'],
    ['{"serial":"1WMHH000X"}', '{"serial":"<REDACTED_SERIAL>"}'],
    ['[ro.serialno]: [1WMHH000X]', '[ro.serialno]: [<REDACTED_SERIAL>]'],
    ['HOME=/home/akira', 'HOME=/home/<REDACTED_USER>'],
    [String.raw`C:\Users\akira`, String.raw`C:\Users\<REDACTED_USER>`],
    ['/home/akira failed to open /tmp/x', '/home/<REDACTED_USER> failed to open /tmp/x'],
  ])('redacts sensitive values in %s', (line, expected) => {
    expect(redactSensitiveLog(line)).toBe(expected)
  })

  it('masks IPv4, email, Windows/macOS/Linux user paths and serials', () => {
    const text = String.raw`192.168.0.5:5555 dev+xp@example.com C:\Users\Jane Doe\Unity /Users/akira/Build /home/太郎/game serial=QUEST-001 serial_number:"Quest 02" 999.168.0.5`
    expect(redactSensitiveLog(text)).toBe(String.raw`<REDACTED_IP>:5555 <REDACTED_EMAIL> C:\Users\<REDACTED_USER>\Unity /Users/<REDACTED_USER>/Build /home/<REDACTED_USER>/game serial=<REDACTED_SERIAL> serial_number:<REDACTED_SERIAL> 999.168.0.5`)
  })

  it('applies redaction to both user metadata and the trace by default and supports opting out', () => {
    const analysis = analyzeCrashLog('Fatal signal 11 at /home/akira/app\nserial=QUEST-001')
    const metadata = { deviceName: 'Quest 192.168.1.8', appVersion: 'dev@example.com', notes: 'Use /Users/jane/build' }
    const report = buildCrashReportMarkdown(analysis, { ...metadata, redact: true })
    expect(report).toBe(buildCrashReportMarkdown(analysis, metadata))
    for (const heading of ['環境', '要約', '再現手順・メモ', '検出イベント', '抜粋スタックトレース', '対処チェックリスト']) {
      expect(report).toContain('## ' + heading)
    }
    const raw = buildCrashReportMarkdown(analysis, { ...metadata, redact: false })
    for (const secret of ['192.168.1.8', 'dev@example.com', '/Users/jane/build', '/home/akira/app', 'QUEST-001']) {
      expect(report).not.toContain(secret)
      expect(raw).toContain(secret)
    }
    expect(report).toContain('- [ ] ')
  })

  it('keeps Markdown delimiters and HTML in quoted input inside code blocks', () => {
    const analysis = analyzeCrashLog('SIGABRT\n```\n<script>alert(1)</script>')
    expect(buildCrashReportMarkdown(analysis, { notes: '# injected heading\r\n\r\n[link](https://example.com)' }))
      .toContain('    # injected heading\n    \n    [link](https://example.com)')
    expect(buildCrashReportMarkdown(analysis, {})).toContain('    ```\n    <script>alert(1)</script>')
  })
})

describe('Sonnet R2 regressions', () => {
  it.each(['V', 'D', 'I', 'W'])('treats %s-level caught exceptions as warnings', level => {
    for (const exception of ['SecurityException', 'OutOfMemoryError']) {
      const analysis = analyzeCrashLog(`${level}/System.err( 1): java.lang.${exception}: caught`)
      expect(analysis.status).toBe('warnings')
      expect(analysis.findings).toMatchObject([{ severity: 'medium' }])
    }
    expect(analyzeCrashLog(`${level}/System.err( 1): FATAL EXCEPTION: main`).status).toBe('crashed')
  })

  it.each([
    ['/' + 'a'.repeat(64) + '=dev@example.com', '/' + 'a'.repeat(64) + '=<REDACTED_EMAIL>'],
    ['?email=dev@example.com&next=1', '?email=<REDACTED_EMAIL>&next=1'],
  ])('redacts email after URL delimiters in %s', (input, expected) => {
    expect(redactSensitiveLog(input)).toBe(expected)
  })

  it.each([
    ['#00 pc 1a2b /vendor/lib64/hw/android.hardware.graphics.mapper@4.0-impl-qti-display.so', '#00 pc 1a2b /vendor/lib64/hw/android.hardware.graphics.mapper@4.0-impl-qti-display.so'],
    ["'dev@example.com'", "'<REDACTED_EMAIL>'"],
    ['module@4.0-impl.example', 'module@4.0-impl.example'],
    ['module@vendor.so', 'module@vendor.so'],
  ])('preserves HAL libraries and surrounding email quotes in %s', (input, expected) => {
    expect(redactSensitiveLog(input)).toBe(expected)
  })

  it.each([
    [String.raw`C:\\Users\\akira\\file`, String.raw`C:\\Users\\<REDACTED_USER>\\file`],
    [String.raw`C:\Users\Jane Doe`, String.raw`C:\Users\<REDACTED_USER>`],
    [String.raw`"C:\Users\Jane Doe"`, String.raw`"C:\Users\<REDACTED_USER>"`],
    ['/home/akira failed to open /tmp/x', '/home/<REDACTED_USER> failed to open /tmp/x'],
  ])('redacts the complete username in %s', (input, expected) => {
    expect(redactSensitiveLog(input)).toBe(expected)
  })

  it.each([
    ['device_serial=1WMHH000X', 'device_serial=<REDACTED_SERIAL>'],
    ['deviceSerial: 1WMHH000X', 'deviceSerial: <REDACTED_SERIAL>'],
    ['{"device_serial":"1WMHH000X"}', '{"device_serial":"<REDACTED_SERIAL>"}'],
    ['{"deviceSerial":"1WMHH000X"}', '{"deviceSerial":"<REDACTED_SERIAL>"}'],
  ])('redacts device serials in %s', (input, expected) => {
    expect(redactSensitiveLog(input)).toBe(expected)
  })

  it('does not report constructor stack frames as independent findings', () => {
    const analysis = analyzeCrashLog('E/AndroidRuntime( 1): FATAL EXCEPTION: main\nE/AndroidRuntime( 1):     at com.example.App.<init>(App.java:10)')
    expect(analysis.findings).toHaveLength(1)
    expect(analysis.findings[0].snippet.join('\n')).toContain('App.<init>')
  })
})

describe('Phase 17 R3 regressions', () => {
  it.each([
    '[ro.boot.serialno]: [1WMHH000X]',
    '[ro.vendor.boot.serialno]: [1WMHH000X]',
    '{"ro.serialno":"1WMHH000X"}',
    '{"ro.boot.serialno":"1WMHH000X"}',
  ])('redacts the serial while preserving property syntax in %s', input => {
    expect(redactSensitiveLog(input)).toBe(input.replace('1WMHH000X', '<REDACTED_SERIAL>'))
  })

  it.each([
    ["C:\\Users\\O'Brien\\x", 'C:\\Users\\<REDACTED_USER>\\x'],
    ["/home/o'brien", '/home/<REDACTED_USER>'],
    ["/home/o'brien/app", '/home/<REDACTED_USER>/app'],
    ["'/home/akira'", "'/home/<REDACTED_USER>'"],
    ["/mnt/c/Users/Jane Doe/x", '/mnt/c/Users/<REDACTED_USER>/x'],
    ["'/mnt/d/Users/Jane O'Brien'", "'/mnt/d/Users/<REDACTED_USER>'"],
  ])('redacts the full username and preserves surrounding quotes in %s', (input, expected) => {
    expect(redactSensitiveLog(input)).toBe(expected)
  })

  it('keeps a RuntimeException constructor frame only in the fatal event snippet', () => {
    const fatal = 'E/AndroidRuntime( 1): FATAL EXCEPTION: main'
    const frame = 'E/AndroidRuntime( 1):     at java.lang.RuntimeException.<init>(RuntimeException.java:1)'
    expect(analyzeCrashLog(fatal + '\n' + frame).findings).toMatchObject([
      { category: 'java', matchedLine: fatal, snippet: [fatal, frame] },
    ])
  })

  it.each([
    'at com.android.server.Watchdog.run(Watchdog.java:1)',
    'E/AndroidRuntime( 1):     at com.android.server.Watchdog.run(Watchdog.java:123)',
    '    at java.lang.OutOfMemoryError.<init>(Unknown Source)',
  ])('ignores rule keywords in stack frame %s', frame => {
    expect(analyzeCrashLog(frame)).toMatchObject({ status: 'clean', findings: [] })
  })

  it('keeps an exception message that mentions a method inline', () => {
    expect(analyzeCrashLog('RuntimeException at com.example.App.run(App.java:1)').findings)
      .toMatchObject([{ category: 'java' }])
  })
})
