import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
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
  expect(renderToStaticMarkup(<LogcatViewer serial="abc" />)).toContain('受信開始')
  expect(renderToStaticMarkup(<LogcatViewer serial="abc" autoStart />)).toContain('受信停止')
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
