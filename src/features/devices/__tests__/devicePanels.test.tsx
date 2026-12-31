import * as bridge from '@/lib/tauriBridge'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import * as inlineError from '@/components/ui/InlineError'
import { buildCommands, filterCommands } from '@/core/commands'
import { CRASH_SAMPLES } from '@/core/crashAnalyzer'
import * as store from '@/store/useAppStore'
import { CrashAnalyzerPanel } from '../CrashAnalyzerPanel'
import DevicesView from '../DevicesView'
import * as resources from '../useResource'
import { DeviceFilesPanel } from '../DeviceFilesPanel'
import { DeviceDeployPanel } from '../DeviceDeployPanel'
import { DevicePerfPanel } from '../DevicePerfPanel'
import { LogcatViewer } from '../LogcatViewer'

it('shows only the wireless action for the selected transport and waits for an APK', () => {
  const props = { installed: vi.fn(), reconnect: vi.fn(), startLogs: vi.fn() }
  const device = { state: 'device', api: null, manufacturer: null, model: 'Quest', battery: null, temperature: null, resolution: null }
  const usb = renderToStaticMarkup(<DeviceDeployPanel {...props} device={{ ...device, connection: 'USB', serial: 'abc' }} />)
  expect(usb).toContain('Wi-Fi に切り替え')
  expect(usb).toMatch(/<button[^>]*disabled[^>]*>デプロイ</)
  expect(usb).toContain('デプロイ後に Logcat 開始')
  const wifi = renderToStaticMarkup(<DeviceDeployPanel {...props} device={{ ...device, connection: 'Wi-Fi', serial: '192.168.0.1:5555' }} />)
  expect(wifi).toContain('Wi-Fi を切断')
  expect(wifi).not.toContain('Wi-Fi に切り替え')
})

it('gates performance controls on a device and starts Logcat only on request', () => {
  expect(renderToStaticMarkup(<DevicePerfPanel />)).toMatch(/<button[^>]*disabled[^>]*>計測開始</)
  const html = renderToStaticMarkup(<DevicePerfPanel serial="abc" />)
  expect(html).toContain('Quest に適用')
  expect(html).toContain('aria-label="FPS の推移。データなし"')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Profiler CSV 保存</)
  for (const target of [renderToStaticMarkup(<DevicePerfPanel />), html]) {
    expect(target).toContain('サンプル計測で試す')
    expect(target).toMatch(/<button[^>]*aria-pressed="false"[^>]*>サンプル計測で試す</)
    expect(target).not.toMatch(/<button[^>]*disabled[^>]*>サンプル計測で試す</)
    for (const hz of ['72 Hz', '80 Hz', '90 Hz', '120 Hz']) expect(target).toContain(hz)
    expect(target).toMatch(/<button[^>]*disabled[^>]*>Markdown コピー</)
    expect(target).toMatch(/<button[^>]*disabled[^>]*>Portfolio に保存</)
    expect(target).toMatch(/<button[^>]*>Profiler 比較を開く</)
    expect(target.match(/class="primary"/g)).toHaveLength(1)
  }
  expect(renderToStaticMarkup(<LogcatViewer serial="abc" />)).toContain('受信開始')
  expect(renderToStaticMarkup(<LogcatViewer serial="abc" autoStart />)).toContain('受信停止')
})

function mockStoppedPerfState(sample: boolean, error = '', { fps = 60, targetHz = 90 } = {}) {
  const liveSample: bridge.DevicePerfSample = {
    timestampMs: 1000, fps, frameMs: 1000 / fps, memoryUsedMb: null,
    memoryTotalMb: null, batteryPercent: null, temperatureC: null,
  }
  const setRunning = vi.fn()
  const setError = vi.fn()
  const setSample = vi.fn()
  const state = vi.spyOn(React, 'useState')
    .mockReturnValueOnce([[liveSample], vi.fn()])
    .mockReturnValueOnce([false, setRunning])
    .mockReturnValueOnce([false, vi.fn()])
    .mockReturnValueOnce([error, setError])
    .mockReturnValueOnce([targetHz, vi.fn()])
    .mockReturnValueOnce([sample, setSample])
  return { state, setRunning, setError, setSample }
}

it.each([
  { fps: 360, targetHz: 72, ticks: ['360', '72'] },
  { fps: 240, targetHz: 72, ticks: ['240', '72', '0'] },
  { fps: 90, targetHz: 72, ticks: ['120', '72', '0'] },
  { fps: 100, targetHz: 90, ticks: ['120', '90', '60', '0'] },
  { fps: 90, targetHz: 90, ticks: ['120', '90', '60', '0'] },
  { fps: 120, targetHz: 120, ticks: ['120', '60', '0'] },
])('renders spaced Y-axis ticks at $fps FPS with a $targetHz Hz target', ({ fps, targetHz, ticks }) => {
  const { state } = mockStoppedPerfState(false, '', { fps, targetHz })
  try {
    const html = renderToStaticMarkup(<DevicePerfPanel serial="abc" />)
    expect(html).toContain('[--text-xs:12px]')
    const chart = html.match(/<figure>.*?<\/figure>/)?.[0] ?? ''
    expect(chart).toContain(`<svg role="img" aria-label="FPS の推移。最新 ${fps.toFixed(1)} FPS。右端が最新です"`)
    expect(chart).not.toContain('<text')
    expect(chart).toMatch(new RegExp(`</svg></div><div[^>]*shrink-0[^>]*><span[^>]*>目標 ${targetHz} Hz</span>`))
    for (const stroke of chart.match(/<(?:path|line)\b[^>]*>/g) ?? []) {
      expect(stroke).toContain('vector-effect="non-scaling-stroke"')
    }
    const labels = [...chart.matchAll(/<span[^>]*text-xs[^>]*>(\d+)<\/span>/g)].map(match => match[1])
    expect(labels).toHaveLength(ticks.length)
    expect(labels).toEqual(expect.arrayContaining(ticks))
  } finally {
    state.mockRestore()
  }
})

it.each([true, false])('gates clearing retained live history when sample mode is %s', sample => {
  const { state } = mockStoppedPerfState(sample)
  try {
    const html = renderToStaticMarkup(<DevicePerfPanel serial="abc" />)
    expect(html).toContain(sample ? '<button disabled="">履歴を消去</button>' : '<button>履歴を消去</button>')
  } finally {
    state.mockRestore()
  }
})

it('leaves sample mode when retrying a failed live measurement', () => {
  const { state, setRunning, setError, setSample } = mockStoppedPerfState(true, 'ADB error')
  const alert = vi.spyOn(inlineError, 'InlineError')
  try {
    const html = renderToStaticMarkup(<DevicePerfPanel serial="abc" />)
    expect(html).toContain('再試行</button>')
    alert.mock.calls[0][0].retry()
    expect(setSample).toHaveBeenCalledWith(false)
    expect(setError).toHaveBeenCalledWith('')
    expect(setRunning).toHaveBeenCalledWith(true)
  } finally {
    alert.mockRestore()
    state.mockRestore()
  }
})

it('guides disconnected users and starts the file explorer at the shared storage root', () => {
  const offline = renderToStaticMarkup(<DeviceFilesPanel />)
  expect(offline).toContain('USB デバッグ')
  expect(offline).not.toContain('Push')
  const html = renderToStaticMarkup(<DeviceFilesPanel serial="abc" />)
  expect(html).toContain('value="/sdcard"')
  for (const name of ['Movies', 'Pictures', 'Download', 'Android/data', '上の階層', '再読込', '読込中', 'PC からファイルを送信 (Push)'])
    expect(html).toContain(name)
})

it('offers Pull only for regular files and displays size and device time', () => {
  const modified = '2026-10-23 09:05'
  const data = [
    { name: 'Clips', path: '/sdcard/Clips', isDir: true, sizeBytes: null, modified },
    { name: '映像 01.mp4', path: '/sdcard/映像 01.mp4', isDir: false, sizeBytes: 2048, modified },
  ]
  const resource = vi.spyOn(resources, 'useResource').mockReturnValue({ data, error: '', loading: false, refresh: vi.fn() })
  try {
    const html = renderToStaticMarkup(<DeviceFilesPanel serial="abc" />)
    expect(html).toContain('Clips</button>')
    expect(html).toContain('2 KiB')
    expect(html).toContain(modified)
    expect(html.match(/aria-label="PC に保存[^"]*"/g)).toEqual(['aria-label="PC に保存 (Pull) 映像 01.mp4"'])
  } finally {
    resource.mockRestore()
  }
})


it('opens the crash panel in Web preview through the command palette deep link', () => {
  const [command] = filterCommands(buildCommands({ native: false, oscListening: false }), 'devices:crash')
  expect(command).toMatchObject({
    id: 'devices:crash',
    run: { type: 'link', link: { targetTab: 'devices', presetParams: { panel: 'crash' } } },
  })
  if (command.run.type !== 'link') throw new Error('クラッシュ解析へのリンクがありません')
  const previous = store.useAppStore.getState()
  previous.openDeepLink(command.run.link)
  const current = store.useAppStore.getState()
  const useStore = vi.spyOn(store, 'useAppStore').mockImplementation(selector => selector(current))
  try {
    const html = renderToStaticMarkup(<DevicesView />)
    expect(html).toMatch(/aria-selected="true"[^>]*>クラッシュ解析/)
    expect(html).toContain('ログを入力するか、サンプルを読み込んでください。')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Markdown を保存/)
    for (const sample of CRASH_SAMPLES) expect(html).toContain(sample.label)
  } finally {
    useStore.mockRestore()
    store.useAppStore.setState(previous)
  }
})

it('offers Logcat handoff when configured and renders preloaded input with a redacted report', () => {
  expect(renderToStaticMarkup(<LogcatViewer />)).not.toContain('クラッシュ解析へ送る')
  expect(renderToStaticMarkup(<LogcatViewer onAnalyze={vi.fn()} />))
    .toMatch(/<button[^>]*disabled[^>]*>クラッシュ解析へ送る/)

  const rawLog = CRASH_SAMPLES[0].log + '\nserial=QUEST-001'
  const html = renderToStaticMarkup(<CrashAnalyzerPanel rawLog={rawLog} deviceName="Quest" onLogChange={vi.fn()} />)
  expect(html).toContain('クラッシュ検出')
  expect(html).toContain('ランタイム Unity')
  expect(html).toContain('ネイティブクラッシュ')
  expect(html).toMatch(/<button class="primary">Markdown を保存/)
  expect(html).toContain('serial=&lt;REDACTED_SERIAL&gt;')
  expect(html).toContain('aria-label="バグレポート Markdown プレビュー"')
})

// Simulate the retained file selection while rendering with a new external log.
const retainedFile = vi.hoisted(() => ({ current: false }))
vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useState: (initial: unknown) => {
    if (retainedFile.current && initial === undefined) return [{ name: 'old.log', log: 'file log' }, vi.fn()]
    return react.useState(initial)
  } }
})

it('hides the selected file name when an external log replaces its contents', () => {
  retainedFile.current = true
  try {
    expect(renderToStaticMarkup(<CrashAnalyzerPanel rawLog="file log" onLogChange={vi.fn()} />)).toContain('old.log')
    const html = renderToStaticMarkup(<CrashAnalyzerPanel rawLog="external log" onLogChange={vi.fn()} />)
    expect(html).not.toContain('old.log')
    expect(html).toContain('未選択')
  } finally { retainedFile.current = false }
})

it('enables recent Logcat only for a connected desktop device', () => {
  const panel = (deviceSerial?: string) => renderToStaticMarkup(
    <CrashAnalyzerPanel rawLog="" deviceSerial={deviceSerial} onLogChange={vi.fn()} />)
  const disabled = /<button[^>]*disabled[^>]*>実機から直近ログを取得</
  expect(panel('quest')).toMatch(disabled)
  expect(panel()).toContain('実機ログの取得はデスクトップ版')
  const capabilities = vi.spyOn(bridge, 'getPlatformCapabilities')
  try {
    capabilities.mockReturnValue({ ...bridge.getPlatformCapabilities(), platform: 'desktop', adbDeviceHub: true })
    expect(panel()).toMatch(disabled)
    expect(panel()).toContain('USB デバッグ')
    expect(panel('quest')).not.toMatch(disabled)
    expect(panel('quest')).toContain('実機から直近ログを取得')
    expect(panel('quest')).toContain('直近 500 行')
  } finally {
    capabilities.mockRestore()
  }
})
