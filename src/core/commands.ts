import { GUIDE_MODULES } from '../data/beginnerHardwareGuide'
import { BENCHMARK_PANELS, CALCULATOR_PANELS, GENERATOR_LABELS, WORKSPACES } from '../data/catalog'
import { LESSON_INDEX as LESSONS, TRACKS, type DeepLink, type WorkspaceTab } from '../data/curriculumIndex'
import { ACADEMY_GLOSSARY } from '../data/glossary'
import { GENERATOR_IDS } from './generators'
import { sceneNames } from './snapshots'

export type CommandAction = 'open-ai' | 'toggle-osc' | 'capture' | 'new-artifact' | 'open-glossary'
export interface Command {
  id: string
  group: string
  label: string
  keywords: string
  run:
    | { type: 'tab'; tab: WorkspaceTab }
    | { type: 'link'; link: DeepLink }
    | { type: 'action'; action: CommandAction }
}

export const COMMAND_GROUPS = {
  workspace: 'ワークスペース',
  action: '操作',
  calculator: '計算機',
  scene: '3D シーン',
  lesson: 'レッスン',
  guide: '入門・機材ガイド',
  term: '用語',
  generator: 'コード生成器',
} as const

const link = (targetTab: WorkspaceTab, presetParams: DeepLink['presetParams']) =>
  ({ type: 'link', link: { targetTab, presetParams } }) as const

export function buildCommands({ native, oscListening }: { native: boolean; oscListening: boolean }): Command[] {
  const track = (id: string) => TRACKS.find((item) => item.id === id)?.shortTitle ?? ''
  const action = (id: CommandAction, label: string, keywords: string): Command => ({
    id: 'action:' + id,
    group: COMMAND_GROUPS.action,
    label,
    keywords,
    run: { type: 'action', action: id },
  })
  return [
    ...WORKSPACES.map(
      (item): Command => ({
        id: 'workspace:' + item.id,
        group: COMMAND_GROUPS.workspace,
        label: item.name,
        keywords: item.id + ' ' + item.group + (item.id === 'devices' ? ' 実機 端末 ADB APK Logcat OpenXR Quest 録画' : ''),
        run: { type: 'tab', tab: item.id },
      }),
    ),
    {
      id: 'studio:scaffold',
      group: COMMAND_GROUPS.action,
      label: 'プロジェクト生成 / Scaffold を開く',
      keywords: 'scaffold template プロジェクト生成 Unity Unreal Godot WebXR',
      run: link('studio', { panel: 'scaffold' }),
    },
    {
      id: 'studio:virtual-input',
      group: COMMAND_GROUPS.action,
      label: '仮想入力 / VMC ハーネスを開く',
      keywords: 'virtual input 6dof vmc vrchat osc シナリオ モック',
      run: link('studio', { panel: 'virtual-input' }),
    },
    {
      id: 'studio:action-map',
      group: COMMAND_GROUPS.action,
      label: 'OpenXR Action Map 設計を開く',
      keywords: 'action map openxr controller input bindings quest index pico vive コントローラ 入力',
      run: link('studio', { panel: 'action-map' }),
    },
    {
      id: 'studio:sensory',
      group: COMMAND_GROUPS.action,
      label: '空間オーディオ・ハプティクスラボを開く',
      keywords: 'audio hrtf 空間オーディオ 立体音響 haptics ハプティクス 振動 触覚',
      run: link('studio', { panel: 'sensory' }),
    },
    {
      id: 'studio:hand-tracking',
      group: COMMAND_GROUPS.action,
      label: 'ハンドトラッキングラボを開く',
      keywords: 'studio:hand-tracking hand tracking openxr 26 joints gesture pinch grab point palm ジェスチャー 関節 ピンチ',
      run: link('studio', { panel: 'hand-tracking' }),
    },
    {
      id: 'studio:vrchat-assets',
      group: COMMAND_GROUPS.action,
      label: 'VRChat・Unity 素材を開く',
      keywords: 'studio:vrchat-assets テクスチャ アイコン アバター ギミック ワールド プロップ GLB Prefab PBR PhysBone UdonSharp URP contact receiver sender collider expression gesture fx handsign blink lipsync constraint modular avatar outfit shader atlas',
      run: link('studio', { panel: 'vrchat-assets' }),
    },
    {
      id: 'studio:xr-scenario',
      group: COMMAND_GROUPS.action,
      label: 'XR シナリオを開く',
      keywords: 'studio:xr-scenario session replay 6DoF OSC gesture budget 回帰テスト 入力再生 タイムライン',
      run: link('studio', { panel: 'xr-scenario' }),
    },
    {
      id: 'studio:xr-ci',
      group: COMMAND_GROUPS.action,
      label: 'XR 回帰 CI を開く',
      keywords: 'studio:xr-ci GitHub Actions XR パフォーマンス 回帰 テスト自動化 GPU VRAM APK budget preflight',
      run: link('studio', { panel: 'xr-ci' }),
    },
    {
      id: 'devices:perf',
      group: COMMAND_GROUPS.action,
      label: '実機性能とチューニングを開く',
      keywords: 'quest fps perf tuning 性能 計測',
      run: link('devices', { panel: 'perf' }),
    },
    {
      id: 'devices:files',
      group: COMMAND_GROUPS.action,
      label: '実機ファイル管理を開く',
      keywords: 'adb file manager pull push sdcard persistentdata ファイル 実機',
      run: link('devices', { panel: 'files' }),
    },
    {
      id: 'devices:logcat',
      group: COMMAND_GROUPS.action,
      label: '実機 Logcat ビューアを開く',
      keywords: 'adb logcat ログ quest android',
      run: link('devices', { panel: 'logcat' }),
    },
    {
      id: 'devices:openxr',
      group: COMMAND_GROUPS.action,
      label: 'OpenXR 診断を開く',
      keywords: 'openxr runtime api layer steamvr 診断',
      run: link('devices', { panel: 'openxr' }),
    },
    {
      id: 'devices:crash',
      group: COMMAND_GROUPS.action,
      label: '実機クラッシュ解析を開く',
      keywords: 'devices:crash logcat native openxr anr oom クラッシュ バグレポート',
      run: link('devices', { panel: 'crash' }),
    },
    {
      id: 'lab:texture-budget',
      group: COMMAND_GROUPS.action,
      label: 'テクスチャ圧縮・VRAM を開く',
      keywords: 'lab:texture-budget 3D Lab テクスチャ 予算 ASTC KTX2 BC7 VRAM 圧縮',
      run: link('lab', { panel: 'texture-budget' }),
    },
    {
      id: 'lab:vr-color-lab',
      group: COMMAND_GROUPS.action,
      label: 'VR カラー・OLED を開く',
      keywords: 'lab:vr-color-lab 3D Lab HDR Black Smear Mura 暗部 トーンマッピング ACES AgX',
      run: link('lab', { panel: 'vr-color-lab' }),
    },
    action('capture', '3D Lab で撮影する', 'capture screenshot png スクリーンショット'),
    ...(native
      ? [action('toggle-osc', oscListening ? 'OSC の待受を停止する' : 'OSC の待受を開始する', 'udp listen vrchat')]
      : []),
    ...(
      [
        ['html', '提出用 HTML の書き出しへ移動'],
        ['github', 'GitHub バンドルの書き出しへ移動'],
        ['markdown', 'STAR Markdown の書き出しへ移動'],
      ] as const
    ).map(
      ([format, label]): Command => ({
        id: 'export:' + format,
        group: COMMAND_GROUPS.action,
        label,
        keywords: 'export 出力 提出 ' + format,
        run: link('portfolio', { action: 'export', format }),
      }),
    ),
    action('new-artifact', '新しい作品を追加する', 'portfolio artifact 作成'),
    action('open-ai', 'AI Engine Hub を開く', 'llm ollama 添削 レビュー'),
    action('open-glossary', '単語辞書を開く', 'glossary dictionary 辞書 用語 検索'),
    ...[...CALCULATOR_PANELS, ...BENCHMARK_PANELS].map(
      (panel): Command => ({
        id: 'calculator:' + panel.id,
        group: COMMAND_GROUPS.calculator,
        label: 'commandLabel' in panel ? panel.commandLabel : panel.name,
        keywords: [panel.id, 'calculator 計算', 'keywords' in panel ? panel.keywords : ''].join(' '),
        run: link('calculators', { panel: panel.id }),
      }),
    ),
    ...[...sceneNames].map(
      ([sceneId, name]): Command => ({
        id: 'scene:' + sceneId,
        group: COMMAND_GROUPS.scene,
        label: name,
        keywords: sceneId + ' 3d lab シーン 実験',
        run: link('lab', { sceneId }),
      }),
    ),
    ...LESSONS.map(
      (lesson): Command => ({
        id: 'lesson:' + lesson.id,
        group: COMMAND_GROUPS.lesson,
        label: lesson.title,
        keywords: track(lesson.trackId) + ' ' + lesson.objective,
        run: link('academy', { lesson: lesson.id }),
      }),
    ),
    ...GUIDE_MODULES.map(
      (item): Command => ({
        id: 'guide:' + item.id,
        group: COMMAND_GROUPS.guide,
        label: item.badge + ' ' + item.title,
        keywords: item.id + ' ' + item.part + ' ' + item.audience + ' ' + item.termIds.join(' '),
        run: link('academy', { panel: 'guide', module: item.id }),
      }),
    ),
    ...ACADEMY_GLOSSARY.map(
      (entry): Command => ({
        id: 'term:' + entry.term,
        group: COMMAND_GROUPS.term,
        label: entry.term,
        keywords: (entry.aliases ?? '') + ' ' + track(entry.category),
        run: link('academy', { panel: 'glossary', term: entry.term }),
      }),
    ),
    ...GENERATOR_IDS.map(
      (generatorId): Command => ({
        id: 'generator:' + generatorId,
        group: COMMAND_GROUPS.generator,
        label: GENERATOR_LABELS[generatorId],
        keywords: generatorId + ' code 生成',
        run: link('studio', { panel: 'code', generatorId }),
      }),
    ),
  ]
}

const fold = (text: string) => text.normalize('NFKC').toLowerCase()

/** 空白区切りの全語を含むものを返す。名前が一致するものを先に並べる */
export function filterCommands(commands: readonly Command[], query: string): Command[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return [...commands]
  const inLabel: Command[] = []
  const elsewhere: Command[] = []
  for (const command of commands) {
    const label = fold(command.label)
    const all = label + ' ' + fold(command.group + ' ' + command.keywords)
    if (!words.every((word) => all.includes(word))) continue
    ;(words.every((word) => label.includes(word)) ? inLabel : elsewhere).push(command)
  }
  return [...inLabel, ...elsewhere]
}
