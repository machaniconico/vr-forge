import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { deployUnityAssets, listUnityDeployBackups, previewUnityDeploy, rollbackUnityDeploy } from '@/lib/tauriBridge'
import { VrchatAssetStudioPanel } from '../VrchatAssetStudioPanel'

afterEach(() => vi.unstubAllGlobals())

it('offers direct deployment beside package export only on desktop', () => {
  const render = () => renderToStaticMarkup(<VrchatAssetStudioPanel />)
  const web = render()
  expect(web).toContain('デスクトップ版で利用できます')
  expect(web).not.toContain('Unity へ直接配置')
  expect(web).toContain('.unitypackage 保存')
  vi.stubGlobal('window', {})
  vi.stubGlobal('isTauri', true)
  const desktop = render()
  expect(desktop).toContain('Unity プロジェクトを選択')
  expect(desktop).toContain('.unitypackage 保存')
  expect(desktop).toContain('Unity へ直接配置')
  expect(desktop).not.toContain('配置を実行')
})

it('sends plain byte arrays for preview and deploy and the backup ID for rollback', async () => {
  const invoke = vi.fn()
  vi.stubGlobal('window', { __TAURI_INTERNALS__: { invoke } })
  vi.stubGlobal('isTauri', true)
  const rootPath = '/game'
  const relativePath = 'Assets/VRForge/asset.png'
  const files = [{ relativePath, bytes: Uint8Array.of(0, 255) }]
  await previewUnityDeploy(rootPath, files)
  await deployUnityAssets(rootPath, files)
  invoke.mockResolvedValueOnce(['unity-deploy-test'])
  const [latest] = await listUnityDeployBackups(rootPath)
  await rollbackUnityDeploy(rootPath, latest)
  expect(invoke.mock.calls.map(([command, args]) => [command, args])).toEqual([
    ['preview_unity_deploy', { rootPath, files: [{ relativePath, bytes: [0, 255] }] }],
    ['deploy_unity_assets', { rootPath, files: [{ relativePath, bytes: [0, 255] }] }],
    ['list_unity_deploy_backups', { rootPath }],
    ['rollback_unity_deploy', { rootPath, backupId: 'unity-deploy-test' }],
  ])
})
