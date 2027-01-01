import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OpenXrDiagnostics } from '@/features/devices/OpenXrDiagnostics'
import {
  buildOpenXrHealthJson, buildOpenXrHealthMarkdown, DEFAULT_OPENXR_CHECKLIST, evaluateOpenXrHealth,
  OPENXR_CHECKLIST_ITEMS, type OpenXrHealthInput,
} from '../openXrHealthCheck'

const desktop: OpenXrHealthInput = {
  isDesktop: true,
  diagnostics: {
    active: {
      status: 'available', name: 'Runtime (sTeAmVr)', manifestPath: '/openxr/steamvr.json',
      source: 'registry', steamVrDetected: true,
    },
    candidates: [],
    layers: [],
    advice: [],
  },
  targetRuntime: 'steamvr',
  connectionType: 'usb-link',
  checklist: {
    runtimeConfirmed: true, trackingStable: true, boundaryConfigured: true, refreshRateMatched: true, layerConflictsChecked: true,
  },
}

describe('evaluateOpenXrHealth', () => {
  it('is ready at 80 with a case-insensitive runtime match', () => {
    const report = evaluateOpenXrHealth({
      ...desktop,
      checklist: { ...desktop.checklist, layerConflictsChecked: false },
    })
    expect(report).toMatchObject({ overallStatus: 'ready', score: 80, runtimeMismatch: false })
    expect(report.checks.find(check => check.id === 'target-runtime')?.status).toBe('pass')
  })

  it('blocks desktop without an active runtime even with a complete checklist', () => {
    const diagnostics = desktop.diagnostics!
    const report = evaluateOpenXrHealth({
      ...desktop,
      diagnostics: { ...diagnostics, active: { ...diagnostics.active, status: 'unavailable', name: null } },
    })
    expect(report).toMatchObject({ overallStatus: 'blocked', score: 100, runtimeMismatch: false })
    expect(report.checks.find(check => check.id === 'active-runtime')?.status).toBe('fail')
    expect(report.troubleshootingSteps[0]).toContain('再診断')
  })

  it('prioritizes a target mismatch and includes wireless troubleshooting', () => {
    const report = evaluateOpenXrHealth({ ...desktop, targetRuntime: 'vdxr', connectionType: 'wireless' })
    expect(report).toMatchObject({ overallStatus: 'attention', runtimeMismatch: true })
    expect(report.checks.find(check => check.id === 'target-runtime')?.status).toBe('warn')
    expect(report.troubleshootingSteps[0]).toContain('VDXR')
    expect(report.troubleshootingSteps[1]).toContain('Wi-Fi')
  })

  it('warns at three enabled implicit layers and excludes other layers from the count', () => {
    const implicit = { name: 'Implicit Layer', manifestPath: '/layer.json', kind: 'Implicit', disabled: false } as const
    const diagnostics = desktop.diagnostics!
    const layers = [
      implicit, { ...implicit, manifestPath: '/second.json' },
      { ...implicit, disabled: true },
      { ...implicit, kind: 'Explicit' as const },
      { ...implicit, kind: 'XR_API_LAYER_PATH' as const },
    ]
    expect(evaluateOpenXrHealth({ ...desktop, diagnostics: { ...diagnostics, layers } }))
      .toMatchObject({ overallStatus: 'ready', activeImplicitLayers: 2 })

    const report = evaluateOpenXrHealth({
      ...desktop, diagnostics: { ...diagnostics, layers: [...layers, { ...implicit, manifestPath: '/third.json' }] },
    })
    expect(report).toMatchObject({ overallStatus: 'attention', activeImplicitLayers: 3 })
    expect(report.checks.find(check => check.id === 'implicit-layers')?.status).toBe('warn')
    expect(report.troubleshootingSteps[0]).toContain('API Layer')
  })

  it('offers manual checks and connection advice in Web preview', () => {
    const input: OpenXrHealthInput = {
      ...desktop, isDesktop: false, diagnostics: null, connectionType: 'standalone-adb', checklist: DEFAULT_OPENXR_CHECKLIST,
    }
    const report = evaluateOpenXrHealth(input)
    expect(report).toMatchObject({ overallStatus: 'attention', runtimeMismatch: false, activeImplicitLayers: 0, score: 0 })
    expect(report.checks).toHaveLength(8)
    expect(report.checks.every(check => check.status === 'manual')).toBe(true)
    expect(report.troubleshootingSteps[0]).toContain('adb devices')
    expect(report.troubleshootingSteps.length).toBeLessThanOrEqual(4)
    expect(evaluateOpenXrHealth({ ...input, checklist: desktop.checklist }).overallStatus).toBe('ready')
  })

  it('adds 20 points for each completed checklist item', () => {
    const checklist = { ...DEFAULT_OPENXR_CHECKLIST }
    const scores = [evaluateOpenXrHealth({ ...desktop, checklist }).score]
    for (const { id } of OPENXR_CHECKLIST_ITEMS) {
      checklist[id] = true
      scores.push(evaluateOpenXrHealth({ ...desktop, checklist }).score)
    }
    expect(scores).toEqual([0, 20, 40, 60, 80, 100])
  })
})

describe('health report export', () => {
  it('escapes manifest data as inline Markdown and normalizes long dashes', () => {
    const diagnostics = desktop.diagnostics!
    const name = 'SteamVR\r\n# injected `code` <script>\u2014\u2015'
    const input: OpenXrHealthInput = {
      ...desktop,
      diagnostics: {
        ...diagnostics,
        active: { ...diagnostics.active, name, manifestPath: '/runtime[0].json' },
        layers: [{ name: '`Overlay`', kind: 'Implicit', manifestPath: '/layer[0].json', disabled: false }],
      },
    }
    const markdown = buildOpenXrHealthMarkdown(input, evaluateOpenXrHealth(input))
    expect(markdown).not.toMatch(/[\u2014\u2015]/)
    expect(markdown).toContain('SteamVR \\# injected \\`code\\` &lt;script&gt;\\-\\-')
    expect(markdown).not.toMatch(/^# injected/m)
    expect(markdown).toContain('/runtime\\[0\\]\\.json')
    expect(markdown).toContain('\\`Overlay\\` (Implicit): /layer\\[0\\]\\.json')
  })

  it('round-trips the input and report as formatted JSON', () => {
    const report = evaluateOpenXrHealth(desktop)
    const json = buildOpenXrHealthJson(desktop, report)
    expect(json).toContain('\n  "input": {')
    expect(JSON.parse(json)).toEqual({ input: desktop, report })
  })
})

it('renders the health check and existing diagnostics sections on the server', () => {
  const html = renderToStaticMarkup(createElement(OpenXrDiagnostics))
  expect(html).toContain('接続ヘルスチェック・切り分けレポート')
  expect(html).toContain('アクティブランタイム')
  expect(html).toContain('ランタイム候補')
  expect(html).toContain('OpenXR API Layer')
  expect(html.match(/<select\b/g)).toHaveLength(2)
  for (const label of [
    '対象ランタイム', '自動', 'SteamVR', 'Meta Quest Link', 'VDXR', 'Monado',
    '接続方式', 'USB Link', '無線 Air Link・VD', 'スタンドアロン ADB', 'DisplayPort',
  ]) expect(html).toContain(label)
  expect(html.match(/type="checkbox"/g)).toHaveLength(5)
  for (const { label } of OPENXR_CHECKLIST_ITEMS) expect(html).toContain(label)
  for (const label of ['Markdown コピー', '.md を書き出し', '.json を書き出し']) {
    const button = html.match(/<button\b[^>]*>[^<]*<\/button>/g)?.find(markup => markup.endsWith(`>${label}</button>`))
    expect(button).toBeDefined()
    expect(button).not.toContain('disabled')
  }
  expect(html).toContain('0 / 100')
  expect(html).toContain('自動診断の所見')
  expect(html).toContain('切り分け手順')
})
