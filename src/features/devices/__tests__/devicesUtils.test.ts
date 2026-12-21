import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { adbInstallApk, adbRecordScreen, adbSetupReverse, adbListDevices, adbListPackages, adbStartLogcat, adbStopLogcat, adbUninstallPackage,
  detectAdb, getPlatformCapabilities, inspectOpenXrDiagnostics } from '@/lib/tauriBridge'
import DevicesView from '../DevicesView'
import { appendLogs, deviceState, filterText, metrics } from '../devicesUtils'

it('filters packages and log messages without interpreting regular expressions', () => {
  expect(filterText(['com.VR', 'comxvr'], ' .vr ')).toEqual(['com.VR'])
  expect(filterText(['test', 'I/Unity'], 'unity')).toEqual(['I/Unity'])
  expect(appendLogs(Array(3000).fill('old'), [{ text: 'new' }])).toEqual([...Array(2999).fill('old'), 'new'])
})

it('distinguishes unavailable telemetry from zero and indicates authorization requirements', () => {
  expect(deviceState('unauthorized')).toContain('許可')
  expect(deviceState('offline')).toBe('オフライン')
  expect(metrics({ serial: 'test', connection: 'USB', model: null, manufacturer: null, state: 'device',
    api: null, temperature: 30, battery: 0, resolution: '1200x900' }).map(row => row[1]))
    .toEqual(['0%', '30.0 ℃', '1200 × 900', '不明'])
})

it('keeps all three tabs available in Web preview without native IPC', async () => {
  expect(getPlatformCapabilities().adbDeviceHub).toBe(false)
  expect(await detectAdb()).toMatchObject({ available: false })
  expect(await adbListDevices()).toEqual([])
  expect(await adbListPackages('ABC')).toEqual([])
  expect(await inspectOpenXrDiagnostics()).toMatchObject({ candidates: [], layers: [], active: { status: 'unavailable' } })
  await expect(adbUninstallPackage('ABC', 'com.test')).rejects.toThrow('デスクトップ')
  await expect(adbStartLogcat('ABC', 'all', null, () => {})).rejects.toThrow('デスクトップ')
  await adbStopLogcat()
  const html = renderToStaticMarkup(createElement(DevicesView))
  expect(html).toContain('Web プレビュー')
  expect(html.match(/role="tab"/g)).toHaveLength(3)
})

it('forwards desktop command arguments and delivers ordered Logcat batches', async () => {
  const invoke = vi.fn().mockResolvedValue(null)
  const onBatch = vi.fn()
  const transformCallback = vi.fn().mockReturnValue(7)
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke, transformCallback } })
  vi.stubGlobal('isTauri', true)
  try {
    const serial = '10.0.0.1:5555'
    expect(getPlatformCapabilities().adbDeviceHub).toBe(true)
    await adbListPackages(serial)
    expect(invoke).toHaveBeenLastCalledWith('adb_list_packages', { serial, thirdPartyOnly: true }, undefined)
    await adbInstallApk(serial, '/test build.apk')
    expect(invoke).toHaveBeenLastCalledWith('adb_install_apk', { serial, apkPath: '/test build.apk' }, undefined)
    await adbRecordScreen(serial, 15)
    expect(invoke).toHaveBeenLastCalledWith('adb_record_screen', { serial, durationSecs: 15 }, undefined)
    await adbSetupReverse(serial, 8080)
    expect(invoke).toHaveBeenLastCalledWith('adb_setup_reverse', { serial, port: 8080 }, undefined)
    await adbStartLogcat(serial, 'unity', null, onBatch)
    expect(invoke).toHaveBeenLastCalledWith('adb_start_logcat', {
      serial, preset: 'unity', customFilter: null, lines: expect.objectContaining({ id: 7 }),
    }, undefined)
    const receive = transformCallback.mock.calls[0][0]
    receive({ index: 1, message: [] })
    receive({ index: 0, message: [{ text: 'I/Unity' }] })
    expect(onBatch.mock.calls).toEqual([[[{ text: 'I/Unity' }]], [[]]])
    await adbStopLogcat()
    expect(invoke).toHaveBeenLastCalledWith('adb_stop_logcat', {}, undefined)
  } finally {
    vi.unstubAllGlobals()
  }
})
