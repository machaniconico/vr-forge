import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { GUIDE_MODULES } from '../../data/beginnerHardwareGuide'
import { LESSONS, type DeepLink } from '../../data/curriculum'
import { INTERVIEW_DRILLS, QUIZZES } from '../../data/drills'
import { ACADEMY_GLOSSARY, TOOL_GLOSSARY } from '../../data/glossary'
import { SAMPLE_ARTIFACT } from '../../data/samplePortfolio'
import { CUSTOM_HEADSET } from '../headsets'
import CalculatorsView from '../../features/calculators/CalculatorsView'
import { LauncherRail } from '../../features/dashboard/LauncherRail'
import { CAPTURE_EVENT, perform } from '../../components/ui/CommandPalette'
import DevicesView from '../../features/devices/DevicesView'
import StudioView from '../../features/studio/StudioView'
import { shouldRunHero } from '../../features/dashboard/heroMotion'
import PortfolioView from '../../features/portfolio/PortfolioView'
import { DesktopEnvironmentContext } from '../../lib/desktopEnvironment'
import { useAppStore } from '../../store/useAppStore'
import { buildCommands, COMMAND_GROUPS, filterCommands } from '../commands'
import { dailyChallenge } from '../dailyChallenge'
import { bestReduction, recentEvidence } from '../evidence'
import { learningMatrix } from '../learningMatrix'
import { buildStandalonePortfolioHtml, selectExportArtifacts } from '../portfolioBuilder'
import { nextRank, rankOf } from '../readiness'

const own = { ...SAMPLE_ARTIFACT, id: 'own', title: '自作の作品', isSample: false }

describe('rank gap', () => {
  it('reports points to the next rank at each threshold', () => {
    expect([0, 39, 40, 64, 65, 79, 80, 89, 90, 100].map(rankOf)).toEqual(
      ['D', 'D', 'C', 'C', 'B', 'B', 'A', 'A', 'S', 'S'],
    )
    expect(nextRank(0)).toEqual({ rank: 'C', points: 40 })
    expect(nextRank(72)).toEqual({ rank: 'A', points: 8 })
    expect(nextRank(89)).toEqual({ rank: 'S', points: 1 })
    expect(nextRank(90)).toBeNull()
  })
})

describe('command palette index', () => {
  it('opens a 3D scene for capture from the texture budget panel', () => {
    const dispatchEvent = vi.fn()
    const openDeepLink = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })
    useAppStore.setState({ activeTab: 'lab', recent: { labScene: 'texture-budget' }, openDeepLink })
    try {
      perform('capture')
      expect(dispatchEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: CAPTURE_EVENT }))
      expect(openDeepLink).toHaveBeenCalledWith({ targetTab: 'lab', presetParams: { action: 'capture' } })
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
      vi.unstubAllGlobals()
    }
  })

  const commands = buildCommands({ native: false, oscListening: false })
  const count = (group: string) => commands.filter((command) => command.group === group).length

  it('covers every destination', () => {
    expect(count(COMMAND_GROUPS.workspace)).toBe(7)
    expect(count(COMMAND_GROUPS.calculator)).toBe(21)
    expect(count(COMMAND_GROUPS.scene)).toBe(6)
    expect(count(COMMAND_GROUPS.lesson)).toBe(24)
    expect(count(COMMAND_GROUPS.term)).toBe(ACADEMY_GLOSSARY.length)
    expect(ACADEMY_GLOSSARY).toHaveLength(136)
    expect(TOOL_GLOSSARY).toHaveLength(24)
    expect(count(COMMAND_GROUPS.generator)).toBe(8)
    expect(GUIDE_MODULES).toHaveLength(8)
    expect(count(COMMAND_GROUPS.guide)).toBe(GUIDE_MODULES.length)
    expect(new Set(commands.map((command) => command.id)).size).toBe(commands.length)
  })

  it.each([
    ['audio HRTF 立体音響', 'studio', 'sensory'],
    ['haptics ハプティクス 振動 触覚', 'studio', 'sensory'],
    ['studio:vrchat-assets', 'studio', 'vrchat-assets'],
    ['constraint modular avatar outfit shader atlas', 'studio', 'vrchat-assets'],
    ['studio:xr-scenario', 'studio', 'xr-scenario'],
    ['studio:xr-ci', 'studio', 'xr-ci'],
    ['studio:hand-tracking', 'studio', 'hand-tracking'],
    ['OpenXR ピンチ 関節', 'studio', 'hand-tracking'],
    ['Unity WebXR template', 'studio', 'scaffold'],
    ['OpenXR controller 入力 bindings', 'studio', 'action-map'],
    ['6DoF VMC モック', 'studio', 'virtual-input'],
    ['adb file manager pull push sdcard persistentdata', 'devices', 'files'],
    ['実機 ファイル', 'devices', 'files'],
    ['ADB ログ Android', 'devices', 'logcat'],
    ['SteamVR API layer', 'devices', 'openxr'],
  ])('finds the DevKit destination for %s', (query, targetTab, panel) => {
    expect(filterCommands(commands, query)[0]).toMatchObject({
      id: targetTab + ':' + panel,
      group: COMMAND_GROUPS.action,
      run: { type: 'link', link: { targetTab, presetParams: { panel } } },
    })
  })

  it('shows Devices between Tool Studio and Academy in the six-workspace launcher', () => {
    const html = renderToStaticMarkup(createElement(LauncherRail, { checklist: [] }))
    expect(html.match(/<button/g)).toHaveLength(6)
    expect(html).toMatch(/Tool Studio.*Devices.*Web プレビュー.*デスクトップ版のみ.*Academy/)
    expect(html).not.toContain('OpenXR 未確認')
  })

  it('distinguishes detected and unavailable OpenXR runtimes in the launcher', () => {
    const render = (name: string | null) => renderToStaticMarkup(createElement(
      DesktopEnvironmentContext,
      { value: { runtime: {
        name, status: name ? 'available' : 'unavailable', manifestPath: null, source: null, steamVrDetected: !!name,
      } } },
      createElement(LauncherRail, { checklist: [] }),
    ))
    vi.stubGlobal('window', {})
    vi.stubGlobal('isTauri', true)
    try {
      expect(render('SteamVR')).toContain('OpenXR 検出')
      expect(render(null)).toContain('OpenXR 未検出')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('finds guide modules and the glossary drawer action', () => {
    const ids = (query: string) => filterCommands(commands, query).map((command) => command.id)
    expect(ids('BOM')).toEqual(expect.arrayContaining(['guide:h-2', 'guide:h-3']))
    expect(ids('Level 1')).toContain('guide:level-1')
    expect(ids('単語辞書')).toContain('action:open-glossary')
    expect(ids('VRChat アバターランク')).toContain('term:VRChat アバターランク')
    expect(ids('Udon 同期帯域')).toContain('term:Udon 同期帯域')
  })

  it('opens the selected guide module from every guide command', () => {
    try {
      for (const item of GUIDE_MODULES) {
        const command = commands.find((entry) => entry.id === 'guide:' + item.id)!
        if (command.run.type !== 'link') throw new Error('link ではありません')
        useAppStore.getState().openDeepLink(command.run.link)
        expect(useAppStore.getState()).toMatchObject({ activeTab: 'academy', academyPanel: 'guide', guideModuleId: item.id })
      }
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it('offers the OSC action only on desktop', () => {
    const has = (list: typeof commands) => list.some((command) => command.id === 'action:toggle-osc')
    expect(has(commands)).toBe(false)
    expect(has(buildCommands({ native: true, oscListening: false }))).toBe(true)
  })

  it('matches all words, ignores width and case, and ranks label hits first', () => {
    expect(filterCommands(commands, 'ＰＰＤ')[0].label).toContain('PPD')
    expect(filterCommands(commands, 'stereo frustum')[0].id).toBe('scene:stereo')
    expect(filterCommands(commands, '存在しない語')).toEqual([])
    expect(filterCommands(commands, '   ')).toHaveLength(commands.length)
  })
})

describe('learning matrix', () => {
  it('has 60 cells with lesson, quiz and drill states and deep links', () => {
    const rows = learningMatrix({
      completedLessonIds: [LESSONS[0].id],
      quizAnswers: { [QUIZZES[0].id]: (QUIZZES[0].correctIndex + 1) % 4 },
      drillAnswers: { [INTERVIEW_DRILLS[0].id]: INTERVIEW_DRILLS[0].correctIndex },
    })
    const cells = rows.flatMap((row) => row.cells)
    expect(rows).toHaveLength(6)
    expect(cells).toHaveLength(60)
    expect(cells.find((cell) => cell.id === LESSONS[0].id)?.state).toBe('done')
    expect(cells.find((cell) => cell.id === QUIZZES[0].id)).toMatchObject({
      state: 'wrong',
      deepLink: { presetParams: { panel: 'quizzes', question: QUIZZES[0].id } },
    })
    expect(cells.find((cell) => cell.id === INTERVIEW_DRILLS[0].id)).toMatchObject({
      state: 'done',
      deepLink: { presetParams: { panel: 'drills' } },
    })
  })
})

describe('daily challenge', () => {
  it('is stable within a local day and changes on the next day', () => {
    const morning = dailyChallenge(new Date(2026, 11, 13, 0, 1))
    expect(dailyChallenge(new Date(2026, 11, 13, 23, 59)).question.id).toBe(morning.question.id)
    expect(morning.day).toBe('2026-12-13')
    expect(dailyChallenge(new Date(2026, 11, 14)).question.id).not.toBe(morning.question.id)
  })

  it('cycles through every quiz and drill', () => {
    const total = QUIZZES.length + INTERVIEW_DRILLS.length
    const ids = Array.from({ length: total }, (_, i) => dailyChallenge(new Date(2027, 0, 1 + i)).question.id)
    expect(new Set(ids).size).toBe(total)
  })
})

describe('recent evidence', () => {
  it('reports the largest cost reduction and ignores higher-is-better metrics', () => {
    expect(bestReduction({ 'GPU ms': 14, 'Draw calls': 200 }, { 'GPU ms': 11.2, 'Draw calls': 100 })).toMatchObject({
      metric: 'Draw calls',
      percent: 50,
    })
    expect(bestReduction({ FPS: 90, PPD: 25 }, { FPS: 45, PPD: 20 })).toBeNull()
    expect(bestReduction({ 'GPU ms': 0 }, { 'GPU ms': 0 })).toBeNull()
  })

  it('sorts by date and leaves the sample artifact out', () => {
    const items = recentEvidence({
      snapshots: [],
      benchmarks: [
        { id: 'b', title: 'b', category: 'gpu', headsetId: 'quest-3', createdAt: '2026-05-01T00:00:00Z', beforeMetrics: {}, afterMetrics: {}, notes: '' },
      ],
      artifacts: [SAMPLE_ARTIFACT, { ...own, createdAt: '2026-06-01T00:00:00Z' }],
    })
    expect(items.map((item) => item.id)).toEqual(['own', 'b'])
  })
})

describe('export selection', () => {
  it('excludes samples by default and honours an explicit choice', () => {
    const all = [SAMPLE_ARTIFACT, own]
    expect(selectExportArtifacts(all, {})).toEqual([own])
    expect(selectExportArtifacts(all, { [SAMPLE_ARTIFACT.id]: true, own: false })).toEqual([SAMPLE_ARTIFACT])
    const html = buildStandalonePortfolioHtml({
      profile: { name: 'n', targetRole: '', focus: '', bio: '', githubUrl: '', xUrl: '', zennUrl: '', setupSteps: '', knownLimitations: '' },
      artifacts: selectExportArtifacts(all, {}),
    })
    expect(html).toContain('自作の作品')
    expect(html).not.toContain(SAMPLE_ARTIFACT.title)
  })
})

describe('hero motion gate', () => {
  const running = { paused: false, documentHidden: false, windowFocused: true, inViewport: true, reducedMotion: false }
  it('stops for any single reason', () => {
    expect(shouldRunHero(running)).toBe(true)
    expect(shouldRunHero({ ...running, paused: true })).toBe(false)
    expect(shouldRunHero({ ...running, documentHidden: true })).toBe(false)
    expect(shouldRunHero({ ...running, windowFocused: false })).toBe(false)
    expect(shouldRunHero({ ...running, inViewport: false })).toBe(false)
    expect(shouldRunHero({ ...running, reducedMotion: true })).toBe(false)
  })
})

describe('deep link rendering', () => {
  const broken = { toString: 0 }

  function render(link: DeepLink, view: typeof CalculatorsView) {
    const initial = useAppStore.getInitialState()
    const defaults = { ...initial }
    try {
      useAppStore.getState().openDeepLink(link)
      // サーバー描画の zustand は getInitialState() を読む
      Object.assign(initial, useAppStore.getState())
      return renderToStaticMarkup(createElement(view))
    } finally {
      Object.assign(initial, defaults)
      useAppStore.setState(defaults, true)
    }
  }
  const link = (targetTab: DeepLink['targetTab'], params: Record<string, unknown>) =>
    ({ targetTab, presetParams: params }) as DeepLink

  it.each(['store-preflight', 'APK 静的解析', 'ストア審査'])('opens the store checklist via %s', query => {
    const command = filterCommands(buildCommands({ native: false, oscListening: false }), query)[0]
    expect(command).toMatchObject({ id: 'calculator:store-preflight', group: COMMAND_GROUPS.calculator })
    if (command.run.type !== 'link') throw new Error('リンクが必要です')
    const html = render(command.run.link, CalculatorsView)
    expect(html).toMatch(/aria-selected="true"[^>]*>ストア審査プリフライト</)
    expect(html).toContain('デスクトップ版')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('Markdown を保存')
  })

  it.each(['foveated-rendering', 'DFR ETFR VRS', 'アイトラッキング 視線追跡'])('opens the foveation lab via %s', query => {
    const command = filterCommands(buildCommands({ native: false, oscListening: false }), query)[0]
    expect(command).toMatchObject({
      id: 'calculator:foveated-rendering', group: COMMAND_GROUPS.calculator,
      run: { type: 'link', link: { targetTab: 'calculators', presetParams: { panel: 'foveated-rendering' } } },
    })
    if (command.run.type !== 'link') throw new Error('リンクが必要です')
    const html = render(command.run.link, CalculatorsView)
    expect(html).toMatch(/aria-selected="true"[^>]*>フォービエーション</)
    expect(html).toContain('シェーディング削減率')
    expect(html).toContain('aria-label="片眼 FOV')
    expect(html).toContain('OVRManager.fixedFoveatedRenderingLevel')
    expect(html).not.toContain('Eye-to-Photon 遅延')
  })

  it.each(['netcode-budget', 'ネットコード帯域', '同期遅延 MTU'])('opens the netcode simulator via %s', query => {
    const command = filterCommands(buildCommands({ native: false, oscListening: false }), query)[0]
    expect(command).toMatchObject({
      id: 'calculator:netcode-budget', group: COMMAND_GROUPS.calculator,
      run: { type: 'link', link: { targetTab: 'calculators', presetParams: { panel: 'netcode-budget' } } },
    })
    if (command.run.type !== 'link') throw new Error('リンクが必要です')
    const html = render(command.run.link, CalculatorsView)
    expect(html).toMatch(/aria-selected="true"[^>]*>ネットコード帯域</)
    expect(html.match(/type="range"/g)).toHaveLength(5)
    expect(html).toContain('MTU 超過')
    expect(html).toContain('推奨補間バッファ')
    expect(html).toContain('aria-label="下り帯域は 2 人で')
    expect(html).toContain('現在 40 人で 708.8 kbps')
  })

  it.each(['空間 UI 可読性', 'VAC', 'spatial-ui'])('opens the spatial UI checker via %s', query => {
    const commands = buildCommands({ native: false, oscListening: false })
    const command = filterCommands(commands, query)[0]
    expect(command).toMatchObject({
      id: 'calculator:spatial-ui', group: COMMAND_GROUPS.calculator,
      run: { type: 'link', link: { targetTab: 'calculators', presetParams: { panel: 'spatial-ui' } } },
    })
    if (command.run.type !== 'link') throw new Error('リンクが必要です')
    const html = render(command.run.link, CalculatorsView)
    expect(html).toMatch(/aria-selected="true"[^>]*>空間 UI 可読性</)
    expect(html.match(/type="range"/g)).toHaveLength(4)
    expect(html.match(/type="number"/g)).toHaveLength(4)
    expect(html).toContain('aria-label="VAC 距離図')
    expect(html).toContain('推奨値を適用')
  })

  it('opens the PhysBone calculator from the command palette', () => {
    const command = filterCommands(buildCommands({ native: false, oscListening: false }), 'physbone-budget')[0]
    expect(command).toMatchObject({
      id: 'calculator:physbone-budget', group: COMMAND_GROUPS.calculator,
      run: { type: 'link', link: { targetTab: 'calculators', presetParams: { panel: 'physbone-budget' } } },
    })
    if (command.run.type !== 'link') throw new Error('リンクが必要です')
    const html = render(command.run.link, CalculatorsView)
    expect(html).toMatch(/aria-selected="true"[^>]*>PhysBone 予算</)
    expect(html).toContain('Quest Good')
    expect(html).toContain('PC Excellent')
  })

  it.each(['vrchat-memory-budget', 'メモリ・DL容量', 'AssetBundle BlendShape'])(
    'opens the VRChat memory budget calculator via %s',
    query => {
      const command = filterCommands(buildCommands({ native: false, oscListening: false }), query)[0]
      expect(command).toMatchObject({
        id: 'calculator:vrchat-memory-budget', group: COMMAND_GROUPS.calculator,
        run: { type: 'link', link: { targetTab: 'calculators', presetParams: { panel: 'vrchat-memory-budget' } } },
      })
      if (command.run.type !== 'link') throw new Error('リンクが必要です')
      const html = render(command.run.link, CalculatorsView)
      expect(html).toMatch(/aria-selected="true"[^>]*>メモリ・DL容量</)
      expect(html).toContain('PC のメモリ・DL容量比較')
      expect(html).toContain('Quest のメモリ・DL容量比較')
    },
  )

  it('guides an unconfigured custom headset to the optics panel', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: null })
    const html = render(link('calculators', { panel: 'spatial-ui' }), CalculatorsView)
    expect(html).toContain('PPD を計算できません')
    expect(html).not.toContain('推奨値を適用')
  })

  it('uses the selected headset average PPD for spatial text', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: {
      ...CUSTOM_HEADSET, width: 2000, height: 1800, fovHorizontal: 100, fovVertical: 100,
    } })
    const html = render(link('calculators', { panel: 'spatial-ui' }), CalculatorsView)
    expect(html).toContain('19.00 PPD')
    expect(html).toContain('12.10 px')
  })

  it('opens the XR scenario timeline with the command link', () => {
    const html = render(link('studio', { panel: 'xr-scenario' }), StudioView)
    expect(html).toMatch(/aria-selected="true"[^>]*>XR シナリオ</)
    expect(html).toContain('.xr-scenario.json')
  })

  it('opens the XR regression workflow with the command link', () => {
    const html = render(link('studio', { panel: 'xr-ci' }), StudioView)
    expect(html).toMatch(/aria-selected="true"[^>]*>XR 回帰 CI</)
    expect(html).toContain('.github/workflows/xr-preflight-ci.yml')
  })

  it('opens the sensory lab with the command link', () => {
    const html = render(link('studio', { panel: 'sensory' }), StudioView)
    expect(html).toMatch(/aria-selected="true"[^>]*>音響・触覚</)
    expect(html).toContain('試聴開始')
    expect(html).toContain('PannerNode')
  })

  it('opens the Action Map editor with the command link', () => {
    const html = render(link('studio', { panel: 'action-map' }), StudioView)
    expect(html).toMatch(/aria-selected="true"[^>]*>Action Map</)
    expect(html).toContain('互換性診断')
    expect(html).toContain('Gameplay.inputactions')
  })

  it.each([
    ['devices', '実機と APK'],
    ['perf', '性能とチューニング'],
    ['files', 'ファイル管理'],
    ['logcat', 'Logcat'],
    ['openxr', 'OpenXR 診断'],
  ])('selects the Devices tab for %s', (panel, name) => {
    const html = render(link('devices', { panel }), DevicesView)
    expect(html).toContain('aria-selected="true"')
    expect(html.match(/<button[^>]*aria-selected="true"[^>]*>([^<]+)/)?.[1]).toBe(name)
  })

  it('ignores them in the calculators', () => {
    expect(() => render(link('calculators', { panel: broken }), CalculatorsView)).not.toThrow()
    expect(() => render(link('calculators', { panel: 'frame-budget', hz: broken, cpuMs: broken }), CalculatorsView)).not.toThrow()
  })

  it('shows the default instead of a boolean preset in a number input', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: { ...CUSTOM_HEADSET, width: 2345 } })
    const html = render(link('calculators', { panel: 'optics', width: true }), CalculatorsView)
    expect(html).not.toContain('value="true"')
    expect(html).toContain('value="2345"')
  })

  it('ignores them in the portfolio', () => {
    expect(() => render(link('portfolio', { artifactId: broken, category: broken }), PortfolioView)).not.toThrow()
  })

  it('keeps the current guide module when module is not a string', () => {
    try {
      useAppStore.getState().setGuideModule('h-2')
      useAppStore.getState().openDeepLink(link('academy', { panel: 'guide', module: broken }))
      expect(useAppStore.getState()).toMatchObject({ academyPanel: 'guide', guideModuleId: 'h-2' })
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })
})
