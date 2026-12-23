import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { ArchiveDetails, PreflightAuditPanel } from './PreflightAuditPanel'

vi.mock('@/lib/tauriBridge', () => ({ getPlatformCapabilities: () => ({ platform: 'desktop' }) }))

it('offers desktop inspection and all three targets before selection', () => {
  const html = renderToStaticMarkup(<PreflightAuditPanel />)
  expect(html).toContain('APK を選択して静的解析')
  expect(html).toContain('確認待ち')
  expect(html).toContain('Meta Horizon Store VRC')
  expect(html).toContain('SteamVR')
  expect(html).toContain('VRChat')
  expect(html).not.toContain('Web 版')
})

it('renders APK metadata and a semantic size table with empty byte totals', () => {
  const html = renderToStaticMarkup(<ArchiveDetails apk={{
    fileName: 'test.apk', fileSizeBytes: 1000, entryCount: 1, uncompressedSizeBytes: 0,
    hasArm32: false, hasArm64: true, abis: ['arm64-v8a'], hasManifest: true, hasOpenXrLoader: false,
    detectedEngines: ['Unity'], categories: { nativeLibsBytes: 0, assetsAndResBytes: 0, dexBytes: 0, otherBytes: 0 },
    largestEntries: [{ path: 'assets/<name>', compressedBytes: 0, uncompressedBytes: 0 }],
    badging: { packageName: 'test.xr', permissions: ['android.permission.CAMERA'], versionName: null, minSdkVersion: '29', targetSdkVersion: '34' },
  }} />)
  expect(html).toContain('arm64-v8a')
  expect(html).toContain('Unity')
  expect(html).toContain('android.permission.CAMERA')
  expect(html).toContain('assets/&lt;name&gt;')
  expect(html.match(/scope="col"/g)).toHaveLength(3)
  expect(html).not.toMatch(/NaN|Infinity/)
})
