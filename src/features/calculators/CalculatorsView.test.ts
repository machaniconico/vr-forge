import { Children, createElement, isValidElement, useState, type ChangeEvent, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { CUSTOM_HEADSET, type HeadsetProfile } from '@/core/headsets'
import { NETCODE_PRESETS, type NetcodeInput } from '@/core/netcodeBudget'
import { CALCULATOR_CATEGORIES, CALCULATOR_PANELS, filterCalculatorPanels } from '@/data/catalog'
import { VrchatAssetStudioPanel } from '@/features/studio/VrchatAssetStudioPanel'
import { useAppStore } from '@/store/useAppStore'
import { calculatorFields, customHeadsetUpdate, resolveInputs } from './CalculatorsView'
import { NetcodeBudgetPanel } from './NetcodeBudgetPanel'
import { WorldLightingBudgetPanel } from './WorldLightingBudgetPanel'
import { WorldRenderBudgetPanel } from './WorldRenderBudgetPanel'
import { UdonSyncBudgetPanel } from './UdonSyncBudgetPanel'
import { AudioLinkPostProcessPanel } from './AudioLinkPostProcessPanel'
import { PhysBoneBudgetPanel } from './PhysBoneBudgetPanel'
import { VrchatUploadPreflightPanel } from './VrchatUploadPreflightPanel'

vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useState: vi.fn(react.useState) }
})

it.each(CALCULATOR_PANELS.map(({ id }, index) => ({ id, index })))(
  'uses unique input keys in the $id tab',
  ({ index }) => {
    for (const mode of ['Euler', 'Quaternion']) {
      const keys = calculatorFields(index, { mode }).map(([key]) => key)
      expect(keys).toEqual([...new Set(keys)])
    }
  },
)

describe('calculator category filter', () => {
  it('covers all 22 panels across categories without duplicates', () => {
    const all = filterCalculatorPanels('all', '')
    expect(all).toHaveLength(22)
    const categorized = CALCULATOR_CATEGORIES.filter((item) => item.id !== 'all')
      .flatMap((item) => filterCalculatorPanels(item.id, ''))
    expect(categorized).toHaveLength(22)
    expect(new Set(categorized.map((panel) => panel.id)).size).toBe(22)
    expect(new Set(all.map((panel) => panel.id)).size).toBe(22)
    expect(filterCalculatorPanels('audit', '').map((panel) => panel.id)).toEqual([
      'profiler-log', 'model-audit', 'store-preflight',
    ])
  })

  it('filters panels by query across id, name, commandLabel and keywords', () => {
    const vrchat = filterCalculatorPanels('all', 'VRChat').map((panel) => panel.id)
    expect(vrchat).toEqual(expect.arrayContaining([
      'vrchat-upload-preflight', 'vrchat-memory-budget', 'vrchat-audio-budget',
      'world-lighting-budget', 'physbone-budget', 'store-preflight',
    ]))
    expect(filterCalculatorPanels('all', 'PPD').map((panel) => panel.id)).toContain('optics')
    expect(filterCalculatorPanels('all', 'Udon').map((panel) => panel.id)).toContain('udon-sync-budget')
    expect(filterCalculatorPanels('all', '存在しない語')).toEqual([])
  })

  it('normalizes NFKC and requires every whitespace separated term', () => {
    expect(filterCalculatorPanels('vrchat', 'ｖｒｃｈａｔ memory').map((panel) => panel.id)).toEqual([
      'vrchat-memory-budget',
    ])
    expect(filterCalculatorPanels('core', 'VRChat')).toEqual([])
  })
})

describe('vrchat asset deep links', () => {
  it('maps a slug and a numeric mode to vrchatAssetMode', () => {
    try {
      useAppStore.getState().openDeepLink({
        targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode: 'constraints' },
      })
      expect(useAppStore.getState().studio).toMatchObject({ tab: 9, vrchatAssetMode: 11 })
      useAppStore.getState().openDeepLink({
        targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode: 9 },
      })
      expect(useAppStore.getState().studio).toMatchObject({ tab: 9, vrchatAssetMode: 9 })
      useAppStore.getState().openDeepLink({
        targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode: 'contacts' },
      })
      expect(useAppStore.getState().studio.vrchatAssetMode).toBe(9)
      useAppStore.getState().openDeepLink({
        targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode: 'playerdata' },
      })
      expect(useAppStore.getState().studio.vrchatAssetMode).toBe(12)
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it('ignores out-of-range and unknown modes', () => {
    try {
      useAppStore.setState({ studio: { ...useAppStore.getInitialState().studio, vrchatAssetMode: 3 } })
      for (const mode of [13, -1, 1.5, 'unknown']) {
        useAppStore.getState().openDeepLink({
          targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode },
        })
        expect(useAppStore.getState().studio.vrchatAssetMode).toBe(3)
      }
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it('restores a manually selected VRChat asset mode after switching workspace tabs', () => {
    const initial = useAppStore.getInitialState()
    const originalStudio = initial.studio
    let clickContact: (() => void) | undefined
    function Panel() {
      const panel = VrchatAssetStudioPanel()
      clickContact = findButtonClick(panel, 'Contact 設計')
      return panel
    }
    function render() {
      // Zustand reads its initial snapshot during server rendering.
      initial.studio = useAppStore.getState().studio
      return renderToStaticMarkup(createElement(Panel))
    }

    try {
      useAppStore.getState().openDeepLink({
        targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode: 'constraints' },
      })
      expect(render()).toMatch(/<button[^>]+aria-pressed="true"[^>]*>VRC Constraint<\/button>/)
      if (!clickContact) throw new Error('Contact mode button has no click handler')
      clickContact()
      expect(useAppStore.getState().studio.vrchatAssetMode).toBe(9)

      useAppStore.getState().setActiveTab('calculators')
      useAppStore.getState().setActiveTab('studio')
      expect(useAppStore.getState().studio).toMatchObject({ tab: 9, vrchatAssetMode: 9 })
      expect(render()).toMatch(/<button[^>]+aria-pressed="true"[^>]*>Contact 設計<\/button>/)
    } finally {
      initial.studio = originalStudio
      useAppStore.setState(initial, true)
    }
  })
})

describe('custom headset from the optics panel', () => {
  const custom: HeadsetProfile = {
    ...CUSTOM_HEADSET,
    width: 2064,
    height: 2208,
    fovHorizontal: 104,
    fovVertical: 96,
    refreshRates: [72, 90],
  }
  const defaults = () => {
    const values: Record<string, number> = {}
    for (const [k, , d] of calculatorFields(0, {})) if (typeof d === 'number') values[k] = d
    return values as { width: number; height: number; fovHorizontal: number; fovVertical: number; hz: number }
  }

  it('does not overwrite refreshRates [72, 90] when the panel is only opened', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: custom })
    try {
      const values = defaults()
      expect(values).toMatchObject({ width: 2064, height: 2208, fovHorizontal: 104, fovVertical: 96, hz: 90 })
      expect(customHeadsetUpdate(custom, values)).toBeNull()
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it('does not turn a boolean preset width into 1px', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: custom })
    try {
      const preset = { panel: 'optics', width: true }
      // 別の欄を編集すると機材へ反映される。そのとき width は保存値のままであること
      const raw = { ...preset, height: '2300' }
      const { values, errors } = resolveInputs(calculatorFields(0, raw), raw)
      expect(errors).toEqual({})
      expect(values.width).toBe(2064)
      expect(customHeadsetUpdate(custom, values as ReturnType<typeof defaults>)?.profile).toMatchObject({ width: 2064, height: 2300 })
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it.each([true, false])('ignores a boolean %s in a number field', (value) => {
    const { values, errors } = resolveInputs(calculatorFields(0, {}), { width: value, queuedFrames: value })
    expect(errors).toEqual({})
    expect(values).toMatchObject({ width: defaults().width, queuedFrames: 0 })
  })

  it('falls back when boolean and choice fields receive another type', () => {
    const { values } = resolveInputs(calculatorFields(1, {}), { msaa: 'false', asw: 1, ffr: true, target: 2 })
    expect(values).toMatchObject({ msaa: false, asw: false, ffr: 'off', target: resolveInputs(calculatorFields(1, {}), {}).values.target })
  })

  it('keeps preset values of the expected type', () => {
    const optics = resolveInputs(calculatorFields(0, {}), { width: '1832', height: 1920 })
    expect(optics.values).toMatchObject({ width: 1832, height: 1920 })
    const budget = resolveInputs(calculatorFields(1, {}), { msaa: true, ffr: 'high' })
    expect(budget.values).toMatchObject({ msaa: true, ffr: 'high' })
  })

  it('keeps every saved refresh rate when other fields change', () => {
    expect(customHeadsetUpdate(custom, { ...custom, width: 2400, hz: 90 })?.profile.refreshRates).toEqual([72, 90])
    expect(customHeadsetUpdate(custom, { ...custom, hz: 72 })).toBeNull()
  })

  it('adds a new Hz once and replaces it instead of piling up typed values', () => {
    const first = customHeadsetUpdate(custom, { ...custom, hz: 12 })!
    expect(first).toMatchObject({ added: 12, profile: { refreshRates: [12, 72, 90] } })
    const next = customHeadsetUpdate(first.profile, { ...custom, hz: 120 }, first.added)!
    expect(next).toMatchObject({ added: 120, profile: { refreshRates: [72, 90, 120] } })
    const back = customHeadsetUpdate(next.profile, { ...custom, hz: 90 }, next.added)!
    expect(back).toMatchObject({ added: undefined, profile: { refreshRates: [72, 90] } })
  })
})

it('uses the work panel settings for the fifth calculator', () => {
  expect(CALCULATOR_PANELS).toHaveLength(19)
  const index = CALCULATOR_PANELS.findIndex(panel => panel.id === 'spatial-ui')
  expect(resolveInputs(calculatorFields(index, {}), {})).toEqual({
    values: { distanceM: 1.5, canvasWidthM: 1, canvasWidthPx: 1920, fontSizePx: 32 },
    errors: {},
  })
})

it('exposes all eight netcode controls with the social world defaults', () => {
  const index = CALCULATOR_PANELS.findIndex(panel => panel.id === 'netcode-budget')
  expect(resolveInputs(calculatorFields(index, {}), {})).toEqual({
    values: { players: 40, tickHz: 30, trackingPoints: '6', compression: 'quantized-10bit',
      voiceKbps: '32', activeSpeakers: 4, rttMs: 80, jitterMs: 15 },
    errors: {},
  })
})

type ControlProps = {
  children?: ReactNode
  'aria-label'?: string
  onClick?: () => void
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void
}

function findButtonClick(node: ReactNode, label: string): (() => void) | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<ControlProps>(child)) continue
    if (child.type === 'button' && child.props.children === label) return child.props.onClick
    const click = findButtonClick(child.props.children, label)
    if (click) return click
  }
}

function findRange(node: ReactNode, label: string): ControlProps | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<ControlProps>(child)) continue
    if (child.type === 'input' && child.props['aria-label'] === label) return child.props
    const range = findRange(child.props.children, label)
    if (range) return range
  }
}

it('renders each of the five range inputs inside a field label', () => {
  const html = renderToStaticMarkup(createElement(NetcodeBudgetPanel))
  const rangeLabels = (html.match(/<label\b[^>]*>.*?<\/label>/g) ?? [])
    .filter(label => label.includes('<input type="range"'))
  expect(rangeLabels).toHaveLength(5)
  for (const label of rangeLabels) expect(label).toMatch(/^<label class="field">/)
})

it('limits speakers at two players and restores four speakers and the preset at forty players', () => {
  let input: NetcodeInput = NETCODE_PRESETS[0]
  const useNetcodeState: (initial: NetcodeInput) => [NetcodeInput, Dispatch<SetStateAction<NetcodeInput>>] = useState
  const setInput: Dispatch<SetStateAction<NetcodeInput>> = next => {
    input = typeof next === 'function' ? next(input) : next
  }
  function render() {
    vi.mocked(useNetcodeState).mockReturnValueOnce([input, setInput])
    return NetcodeBudgetPanel()
  }
  function changePlayers(valueAsNumber: number) {
    const range = findRange(render(), '参加人数')
    if (!range?.onChange) throw new Error('Player range has no change handler')
    range.onChange({ target: { valueAsNumber } } as ChangeEvent<HTMLInputElement>)
  }

  changePlayers(2)
  const reduced = renderToStaticMarkup(render())
  expect(reduced).toContain('aria-label="同時話者数（自分を除く）" aria-valuetext="1 人" value="1"')
  expect(reduced).toContain('同時話者数（自分を除く）<span class="num">1 人</span>')
  expect(reduced).toContain('<span class="value">56.00</span>')
  expect(input.activeSpeakers).toBe(4)

  changePlayers(40)
  const restored = renderToStaticMarkup(render())
  expect(restored).toContain('aria-label="同時話者数（自分を除く）" aria-valuetext="4 人" value="4"')
  expect(restored).toContain('<option value="vrchat-40" selected="">')
})

it('renders the lighting tab with the Quest room budget and three preview files', () => {
  expect(CALCULATOR_PANELS).toContainEqual(expect.objectContaining({ id: 'world-lighting-budget', name: 'ライティング予算' }))
  const html = renderToStaticMarkup(createElement(WorldLightingBudgetPanel))
  for (const text of ['Quest · 72 Hz', 'Quest 軽量マイルーム 72 Hz', '適合', '推定追加ドローコール', '.unitypackage 保存',
    'MyRoom_LightingSetupEditor.cs', 'MyRoom_LightingBudget.md', 'MyRoom_LightingBudget.json']) {
    expect(html).toContain(text)
  }
  expect(html).toMatch(/<tfoot>.*照明以外に使える時間.*<\/tfoot>/)
  expect(html.match(/h-1\.5 w-full rounded bg-surface-2 overflow-hidden/g)).toHaveLength(3)
  expect(html).not.toContain('<ol')
})

it('renders the Quest Good PhysBone preset, numeric breakdown and Unity exports', () => {
  const html = renderToStaticMarkup(createElement(PhysBoneBudgetPanel))
  for (const text of ['Quest Good 最適化アバター', 'PC Excellent', '目標達成', 'チェーンを追加',
    '共有コライダー', 'Hair_Root', '.unitypackage 保存', 'C# 保存', 'Markdown 保存',
    'QuestAvatar_PhysBoneSetupEditor.cs', 'QuestAvatar_PhysBoneReport.md', 'QuestAvatar_PhysBoneBudget.json']) {
    expect(html).toContain(text)
  }
  expect(html.match(/h-1\.5 w-full rounded bg-surface-2 overflow-hidden/g)).toHaveLength(4)
  expect(html).toMatch(/<td class="num text-right tabular-nums">6<\/td>/)
})

it('renders the render/Occlusion budget tab with the Quest home preset and Unity exports', () => {
  expect(CALCULATOR_PANELS).toContainEqual(expect.objectContaining({
    id: 'world-render-budget', name: '描画・Occlusion 予算',
  }))
  const html = renderToStaticMarkup(createElement(WorldRenderBudgetPanel))
  for (const text of ['Quest · 72 Hz', '小規模ホームワールド（Quest 目標内）', '目標内', 'SetPass Calls',
    'Batches', '推定 GPU', 'Before → After 削減', '改善提案', 'Static Batching', 'Occlusion Culling',
    'エリアを追加', '.unitypackage 保存', 'C# 保存', 'Markdown 保存',
    'Editor/VRForge_CozyHome_WorldRenderAudit.cs', 'VRForge_CozyHome_WorldRenderBudget.md']) {
    expect(html).toContain(text)
  }
  expect(html.match(/h-1\.5 w-full rounded bg-surface-2 overflow-hidden/g)).toHaveLength(3)
})

it('renders the VRChat upload preflight tab with verdict, filters and exports', () => {
  expect(CALCULATOR_PANELS).toContainEqual(expect.objectContaining({
    id: 'vrchat-upload-preflight', name: 'VRChat 公開プリフライト',
  }))
  const html = renderToStaticMarkup(createElement(VrchatUploadPreflightPanel))
  for (const text of ['PC アバター（標準構成）', '総合判定', '公開可能', '公開準備スコア',
    'Markdown 保存', 'JSON 保存', 'Portfolio ベンチマーク保存', 'チェック項目', '状態で絞り込み',
    'Blueprint ID を確認済み', 'ツールを開く']) {
    expect(html).toContain(text)
  }
  expect(html).toContain('aria-label="VRChat 公開プリフライト入力"')
})

it('renders the Udon sync budget tab with presets, scaling table and Unity exports', () => {
  expect(CALCULATOR_PANELS).toContainEqual(expect.objectContaining({
    id: 'udon-sync-budget', name: 'Udon 同期帯域',
  }))
  const html = renderToStaticMarkup(createElement(UdonSyncBudgetPanel))
  for (const text of ['カフェ・雑談ワールド（16 人・余裕）', 'Udon 同期帯域', '予算内', '最大送信帯域',
    '受信帯域', 'Before → After 削減', '人数スケーリング', 'チャンネル別ペイロード上限判定', '改善提案',
    'Continuous を Manual 化', 'bool をビットマスク化', 'short 量子化', 'チャンネルを追加',
    '.unitypackage 保存', 'UdonSharp C# 保存', 'Markdown 保存',
    'VRForge_CafeChat_UdonSyncTemplate.cs', 'VRForge_CafeChat_UdonSyncBudget.md']) {
    expect(html).toContain(text)
  }
  expect(html.match(/h-1\.5 w-full rounded bg-surface-2 overflow-hidden/g)).toHaveLength(2)
})

it('renders the AudioLink and post-process budget tab with presets, warnings and Unity exports', () => {
  expect(CALCULATOR_PANELS).toContainEqual(expect.objectContaining({
    id: 'audiolink-postprocess-budget', name: 'AudioLink・PP 負荷',
  }))
  const html = renderToStaticMarkup(createElement(AudioLinkPostProcessPanel))
  for (const text of ['クラブ・音楽ステージ（PC 標準）', 'AudioLink・PP 負荷', '予算内', '追加 GPU 負荷',
    '追加 VRAM', 'Before → After 削減', 'AudioLink / ポストプロセス内訳',
    'Quest 互換性・VR 酔い警告', 'Quest フォールバック設計チェックリスト', '改善提案',
    'AudioLink を有効化', 'Bloom 高品質（HQ）', 'Quest 時に Post-Processing を無効化',
    'AudioLink を Half Rate に間引き', 'Bloom を標準品質へ下げる',
    '.unitypackage 保存', 'Unity Editor C# 保存', 'Markdown 保存',
    'Editor/VRForge_ClubStagePC_AudioLinkAudit.cs', 'VRForge_ClubStagePC_AudioLinkBudget.md']) {
    expect(html).toContain(text)
  }
  expect(html.match(/h-1\.5 w-full rounded bg-surface-2 overflow-hidden/g)).toHaveLength(2)
})
