import { adbDumpRecentLogcat, adbListDeviceFiles, adbPullDeviceFile, adbPushDeviceFile, adbEnableWireless, adbDisconnectWireless, adbApplyQuestTuning, adbSampleDevicePerf,
  inspectApkArchive, adbInspectApk, adbDeployAndLaunch, detectScrcpy, launchScrcpy, stopScrcpy } from '../tauriBridge'
import { afterEach, expect, it, vi } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { previewServerStart, previewServerStop, previewServerStatus, aiChat, aiDetectProviders, aiListLocalModels, oscSend, oscSendBundle, oscGetMockRules, oscSetMockRules, zipBundle, exportBinaryZip, exportGlbFile, exportUnityPackage, exportProjectZip, applyProjectPatch, rollbackProjectPatch, readProjectTextFile,
  exportPortfolioBundle, listenOscMessages, getPlatformCapabilities, scanUnityQuestAudit, scanLocalProject, inspectOpenXrRuntime, oscStartListener, cancelAiChat, type OscMessage } from '../tauriBridge'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => Boolean(globalThis.window) }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

it('uses Web fallbacks for provider discovery, local model negotiation and chat', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response('{}', { status: 404 }))
    .mockResolvedValueOnce(Response.json({ models: [{ name: 'forge' }, { model: 'local' }, { name: 'forge' }] }))
    .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '左右眼\u2015表示' } }] }))
  vi.stubGlobal('fetch', fetch)
  const baseUrl = 'http://127.0.0.1:11434/v1'
  expect((await aiDetectProviders()).filter(({ available }) => available).map(({ kind }) => kind)).toEqual(['LocalOpenAi'])
  expect(await aiListLocalModels(baseUrl)).toEqual(['forge', 'local'])
  expect(fetch.mock.calls[0][0].href).toBe(baseUrl + '/models')
  expect(fetch.mock.calls[1][0].href).toBe('http://127.0.0.1:11434/api/tags')
  const messages = [{ role: 'user', content: '確認' }] as const
  await expect(aiChat({ provider: 'LocalOpenAi', baseUrl, model: 'forge', messages: [...messages] }))
    .resolves.toEqual({ provider: 'LocalOpenAi', model: 'forge', content: '左右眼-表示' })
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({ model: 'forge', messages, stream: false })
  await expect(aiListLocalModels('file:///etc')).rejects.toThrow()
  await expect(aiChat({ provider: 'GrokCli', messages: [...messages] })).rejects.toThrow('Cloud CLI')
  await expect(oscSend({ host: 'localhost', port: 9000, address: '/test', args: [] })).rejects.toThrow('UDP')
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('builds a downloadable ZIP with nested UTF-8 and binary entries', () => {
  const zip = unzipSync(zipBundle([
    { relativePath: 'README.md', content: '日本語', isBase64: false },
    { relativePath: 'assets/test.png', content: 'AAEC/w==', isBase64: true },
  ]))
  expect(strFromU8(zip['README.md'])).toBe('日本語')
  expect(Array.from(zip['assets/test.png'])).toEqual([0, 1, 2, 255])
  expect(() => zipBundle([{ relativePath: '..\\escape', content: '', isBase64: false }])).toThrow()
})

it('maps IPC DTOs exactly and treats native cancellation as a normal result', async () => {
  vi.stubGlobal('window', {})
  const nativeInvoke = vi.mocked(invoke)
  nativeInvoke.mockResolvedValueOnce('/workspace/export')
  expect(await exportPortfolioBundle([{ relativePath: 'README.md', isBase64: false, content: 'README' }])).toBe('/workspace/export')
  expect(invoke).toHaveBeenLastCalledWith('export_portfolio_bundle', {
    files: [{ relative_path: 'README.md', is_base64: false, content: 'README' }],
  })
  nativeInvoke.mockRejectedValueOnce('Portfolio bundle export canceled')
  await expect(exportPortfolioBundle([])).resolves.toBeNull()
  nativeInvoke.mockResolvedValueOnce([])
  await aiListLocalModels('https://localhost/v1')
  expect(invoke).toHaveBeenLastCalledWith('ai_list_local_models', { baseUrl: 'https://localhost/v1' })

  const received = vi.fn()
  const unlisten = vi.fn()
  const payload: OscMessage = { address: '/test', args: [], source: '127.0.0.1', timestamp_ms: 42 }
  vi.mocked(listen).mockImplementationOnce(async (_name, callback) => {
    callback({ event: 'osc://message', id: 1, payload } as Parameters<typeof callback>[0])
    return unlisten
  })
  expect(await listenOscMessages(received)).toBe(unlisten)
  expect(received).toHaveBeenCalledWith(payload)
})

it('reports capabilities for web and desktop', async () => {
  expect(getPlatformCapabilities()).toEqual({
    platform: 'web', localProjectAudit: false, directProjectExport: false,
    adbDeviceHub: false, openXrRuntime: false, systemTelemetry: false, oscUdp: false, oscRecording: false,
    vrchatAvatars: false, aiChatCancellation: true, windowState: false,
  })
  await expect(scanLocalProject('/workspace')).rejects.toThrow('デスクトップ版')
  await expect(inspectOpenXrRuntime()).resolves.toMatchObject({ status: 'unavailable', name: null })
  expect(invoke).not.toHaveBeenCalled()
  vi.stubGlobal('window', {})
  expect(getPlatformCapabilities()).toEqual({
    platform: 'desktop', localProjectAudit: true, directProjectExport: true,
    adbDeviceHub: true, openXrRuntime: true, systemTelemetry: true, oscUdp: true, oscRecording: true,
    vrchatAvatars: true, aiChatCancellation: true, windowState: true,
  })
  await oscStartListener(9001, true)
  expect(invoke).toHaveBeenLastCalledWith('osc_start_listener', { port: 9001, allowLan: true })
  await scanLocalProject('/workspace')
  expect(invoke).toHaveBeenLastCalledWith('scan_local_project', { rootPath: '/workspace' })
})

it('aborts an in-flight browser chat', async () => {
  vi.stubGlobal('fetch', vi.fn((_url, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
  })))
  const request = aiChat({
    provider: 'LocalOpenAi', baseUrl: 'http://localhost:11434/v1', model: 'forge',
    messages: [{ role: 'user', content: '確認' }],
  }, 99)
  const result = expect(request).rejects.toMatchObject({ name: 'AbortError' })
  await expect(cancelAiChat(99)).resolves.toBe(true)
  await result
  await expect(cancelAiChat(99)).resolves.toBe(false)
})

it('passes a readable project ZIP to the native save dialog', async () => {
  vi.stubGlobal('window', {})
  const relativePath = 'Demo/README.md'
  await exportProjectZip('Demo', [{ relativePath, content: '設定手順' }])
  expect(invoke).toHaveBeenCalledWith('save_project_zip', { name: 'Demo', data: expect.any(Array) })
  const data = vi.mocked(invoke).mock.calls[0][1] as { data: number[] }
  expect(strFromU8(unzipSync(new Uint8Array(data.data))[relativePath])).toBe('設定手順')
})

it('sends the selected root, exact preview snapshot and backup ID to the patch commands', async () => {
  vi.stubGlobal('window', {})
  const rootPath = '/projects/example'
  const relativePath = 'project.godot'
  const files = [{ relativePath, content: '[xr]\nopenxr/enabled=true' }]
  await readProjectTextFile(rootPath, relativePath)
  await applyProjectPatch(rootPath, files, [null])
  await rollbackProjectPatch(rootPath, 'backup-1')
  expect(invoke).toHaveBeenCalledWith('read_project_text_file', { rootPath, relativePath })
  expect(invoke).toHaveBeenCalledWith('apply_project_patch', { rootPath, files, expected: [null] })
  expect(invoke).toHaveBeenCalledWith('rollback_project_patch', { rootPath, backupId: 'backup-1' })
})

it('keeps preview serving unavailable on Web without invoking IPC', async () => {
  await expect(previewServerStatus()).resolves.toMatchObject({ running: false, allowLan: false, hasModel: false })
  await expect(previewServerStart('<html>')).rejects.toThrow('デスクトップ')
  await expect(previewServerStop()).resolves.toBeUndefined()
  expect(invoke).not.toHaveBeenCalled()
})

it('requests loopback with an ephemeral port by default', async () => {
  vi.stubGlobal('window', {})
  await previewServerStart('<html>')
  expect(invoke).toHaveBeenCalledWith('preview_server_start', { html: '<html>', port: 0, allowLan: false, modelBase64: null })
})

it('prevents bundle and mock IPC in Web preview', async () => {
  await expect(oscSendBundle('localhost', 39539, [])).rejects.toThrow('UDP')
  await expect(oscSetMockRules([])).rejects.toThrow('デスクトップ')
  await expect(oscGetMockRules()).rejects.toThrow('デスクトップ')
  expect(invoke).not.toHaveBeenCalled()
})

it('guards device operations on Web and maps desktop payloads', async () => {
  const serial = 'ABC', endpoint = '192.168.0.1:5555', apkPath = '/a b.apk', packageName = 'test.xr'
  const request = { refreshRate: 90, cpuLevel: 0 } as const
  const preset = { mode: 'full', maxFps: 60, bitRateMbps: 8 } as const
  const calls = [
    [() => adbListDeviceFiles(serial, '/sdcard'), 'adb_list_device_files', { serial, remoteDir: '/sdcard' }],
    [() => adbPullDeviceFile(serial, '/sdcard/a b'), 'adb_pull_device_file', { serial, remotePath: '/sdcard/a b' }],
    [() => adbPushDeviceFile(serial, '/sdcard'), 'adb_push_device_file', { serial, remoteDir: '/sdcard' }],
    [() => adbEnableWireless(serial), 'adb_enable_wireless', { serial, port: null }],
    [() => adbDisconnectWireless(endpoint), 'adb_disconnect_wireless', { endpoint }],
    [() => adbApplyQuestTuning(serial, request), 'adb_apply_quest_tuning', { serial, request }],
    [() => adbSampleDevicePerf(serial), 'adb_sample_device_perf', { serial }],
    [() => inspectApkArchive(apkPath), 'inspect_apk_archive', { apkPath }],
    [() => adbInspectApk(apkPath), 'adb_inspect_apk', { apkPath }],
    [() => adbDeployAndLaunch(serial, apkPath, packageName), 'adb_deploy_and_launch', { serial, apkPath, packageName }],
    [() => launchScrcpy(serial, preset), 'launch_scrcpy', { serial, preset }],
  ] as const
  for (const [call] of calls) await expect(call()).rejects.toThrow('デスクトップ')
  expect(await detectScrcpy()).toMatchObject({ available: false })
  await stopScrcpy()
  expect(invoke).not.toHaveBeenCalled()
  vi.stubGlobal('window', {})
  for (const [call, name, payload] of calls) {
    await call()
    expect(invoke).toHaveBeenLastCalledWith(name, payload)
  }
  await detectScrcpy()
  expect(invoke).toHaveBeenLastCalledWith('detect_scrcpy')
  await stopScrcpy()
  expect(invoke).toHaveBeenLastCalledWith('stop_scrcpy')
})

it('rejects Logcat dumps on Web and forwards the serial and optional count on desktop', async () => {
  await expect(adbDumpRecentLogcat('quest')).rejects.toThrow('デスクトップ版')
  expect(invoke).not.toHaveBeenCalled()
  vi.stubGlobal('window', {})
  vi.mocked(invoke).mockResolvedValueOnce('log')
  await expect(adbDumpRecentLogcat('quest')).resolves.toBe('log')
  expect(invoke).toHaveBeenLastCalledWith('adb_dump_recent_logcat', { serial: 'quest', lines: null })
  await adbDumpRecentLogcat('quest', 500)
  expect(invoke).toHaveBeenLastCalledWith('adb_dump_recent_logcat', { serial: 'quest', lines: 500 })
})

it('preserves binary and UTF-8 entries on desktop and rejects unsafe or duplicate paths', async () => {
  vi.stubGlobal('window', {})
  const entries = [
    { relativePath: 'assets/prop.glb', content: Uint8Array.of(0,128,255) },
    { relativePath: 'README.md', content: '小物' },
  ]
  for (const relativePath of ['../prop','/prop','assets\\prop.glb','C:/prop']) {
    await expect(exportBinaryZip('Prop', [...entries,{relativePath,content:''}])).rejects.toThrow()
  }
  expect(invoke).not.toHaveBeenCalled()
  vi.mocked(invoke).mockResolvedValueOnce(null)
  await expect(exportBinaryZip('Prop',entries)).resolves.toBeNull()
  expect(invoke).toHaveBeenCalledWith('save_project_zip',{name:'Prop',data:expect.any(Array)})
  const { data } = vi.mocked(invoke).mock.calls[0][1] as {data:number[]}
  const zip = unzipSync(new Uint8Array(data))
  expect(zip['assets/prop.glb']).toEqual(entries[0].content)
  expect(strFromU8(zip['README.md'])).toBe('小物')
})

it('passes GLB bytes to the desktop save dialog and returns cancellation or the chosen path', async () => {
  vi.stubGlobal('window', {})
  const data = [103, 108, 84, 70, 2, 0, 0, 0, 12, 0, 0, 0]
  const bytes = Uint8Array.of(0, ...data).subarray(1)
  for (const result of [null, '/models/renamed.glb']) {
    vi.mocked(invoke).mockResolvedValueOnce(result)
    await expect(exportGlbFile('Prop.glb', bytes)).resolves.toBe(result)
    expect(invoke).toHaveBeenLastCalledWith('save_glb_file', { defaultName: 'Prop.glb', data })
  }
})

it('downloads GLB views and ZIP blobs on Web, checking magic before download', async () => {
  const link = { click: vi.fn(), remove: vi.fn(), download: '' }
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:test')
  vi.stubGlobal('document', {createElement: () => link, body: {append: vi.fn()}})
  vi.stubGlobal('URL', {createObjectURL, revokeObjectURL: vi.fn()})
  vi.stubGlobal('setTimeout', vi.fn())
  await expect(exportGlbFile('bad.glb',new Uint8Array(3))).rejects.toThrow()
  await expect(exportGlbFile('bad.glb',new Uint8Array(8))).rejects.toThrow()
  const bytes = Uint8Array.of(0,103,108,84,70,2,0).subarray(1)
  expect(await exportGlbFile('test.glb',bytes)).toBe('test.glb')
  expect(link.download).toBe('test.glb')
  expect(await exportBinaryZip('Test',[{relativePath:'test.glb',content:bytes}])).toBe('Test.zip')
  expect(link.click).toHaveBeenCalledTimes(2)
  const [model,archive] = createObjectURL.mock.calls.map(args => args[0])
  expect(model.type).toBe('model/gltf-binary')
  expect(new Uint8Array(await model.arrayBuffer())).toEqual(bytes)
  expect(unzipSync(new Uint8Array(await archive.arrayBuffer()))['test.glb']).toEqual(bytes)
})

it('normalizes Unity package names and passes exact bytes and dialog cancellation through Tauri', async () => {
  vi.stubGlobal('window', {})
  const bytes = new Uint8Array(18)
  bytes.set([31, 139])
  for (const invalid of [bytes.subarray(1), bytes.subarray(0, 17), new Uint8Array(18)]) {
    await expect(exportUnityPackage('Prop', invalid)).rejects.toThrow()
  }
  expect(invoke).not.toHaveBeenCalled()
  for (const result of [null, '/models/Prop.unitypackage']) {
    vi.mocked(invoke).mockResolvedValueOnce(result)
    await expect(exportUnityPackage('Prop.UnityPackage', bytes)).resolves.toBe(result)
    expect(invoke).toHaveBeenLastCalledWith('save_unity_package', {
      defaultName: 'Prop.unitypackage', data: Array.from(bytes),
    })
  }
})

it('downloads a Unity package as gzip on Web', async () => {
  const link = { click: vi.fn(), remove: vi.fn(), download: '' }
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:test')
  vi.stubGlobal('document', { createElement: () => link, body: { append: vi.fn() } })
  vi.stubGlobal('URL', { createObjectURL, revokeObjectURL: vi.fn() })
  vi.stubGlobal('setTimeout', vi.fn())
  const bytes = new Uint8Array(20).subarray(2)
  bytes.set([31, 139])
  expect(await exportUnityPackage('World', bytes)).toBe('World.unitypackage')
  expect(link.download).toBe('World.unitypackage')
  expect(link.click).toHaveBeenCalledOnce()
  const blob = createObjectURL.mock.calls[0][0]
  expect(blob.type).toBe('application/gzip')
  expect(new Uint8Array(await blob.arrayBuffer())).toEqual(bytes)
})

it('guards Quest scans on Web and sends only the selected root on desktop', async () => {
  await expect(scanUnityQuestAudit('/game')).rejects.toThrow('デスクトップ')
  expect(invoke).not.toHaveBeenCalled()
  vi.stubGlobal('window', {})
  await scanUnityQuestAudit('/game')
  expect(invoke).toHaveBeenCalledWith('scan_unity_quest_audit', { rootPath: '/game' })
})
