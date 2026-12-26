import { UDON_PRESETS } from '@/core/vrchatUdonSharp'
import { buildOscGimmickPad } from '@/core/vrchatOscPad'
import { VRCHAT_TEXTURE_PRESETS } from '@/core/vrchatTextures'
import { AVATAR_RANK_PRESETS } from '@/core/vrchatAvatarOptimizer'
import { UdonEditor, AvatarRankEditor, Textures, AvatarEditor, WorldEditor, PropEditor } from '../VrchatAssetStudioPanel'
import { AVATAR_GIMMICK_PRESETS } from '@/core/vrchatAvatarGimmick'
import { WORLD_PACK_PRESETS } from '@/core/vrchatWorldPack'
import { PROP_GLB_PRESETS } from '@/core/vrchatPropGlb'
import { initialSensory } from '../SensoryLabPanel'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { generateCode } from '../../../core/generators'
import { useAppStore } from '../../../store/useAppStore'
import StudioView from '../StudioView'

const initial = useAppStore.getInitialState()
const studio = initial.studio
const key = generateCode('unity-xri', {})[0].filename

// SSR は getInitialState() を読むので、初期状態そのものを差し替えて描画する
function render(drafts: Record<string, string>) {
  initial.studio = { ...studio, tab: 1, generatorId: 'unity-xri', fileIndex: 0, drafts }
  return renderToStaticMarkup(<StudioView />)
}
const buttonTag = (html: string, label: string) =>
  [...html.matchAll(/<button[^>]*>(?:(?!<\/button>).)*<\/button>/gs)].map(([tag]) => tag).find((tag) => tag.includes(label))

beforeEach(() => {
  initial.studio = studio
})

describe('generated code editor', () => {
  it('can restore the generated code after everything was deleted', () => {
    const html = render({ [key]: '' })
    const restore = buttonTag(html, '生成内容に戻す')
    expect(restore).toBeDefined()
    expect(restore).not.toContain('disabled')
    // 祖先の fieldset で無効化されていないこと
    expect(html).not.toMatch(/<fieldset[^>]*disabled/)
    for (const label of ['コピー', 'ファイル保存', 'マイ作品として保存']) expect(buttonTag(html, label)).toContain('disabled')
  })

  it('offers no restore without a draft', () => {
    const html = render({})
    expect(buttonTag(html, '生成内容に戻す')).toBeUndefined()
    expect(buttonTag(html, 'コピー')).not.toContain('disabled')
  })
})

it('uses class-only syntax highlighting and renders generator verification instructions', () => {
  const html = render({ [key]: '// comment\n/* first line\nprivate class Ignored {}\n*/\npublic class Test {}' })
  expect(html).toContain('class="syntax-comment">// comment')
  expect(html).toContain('class="syntax-comment">/* first line\nprivate class Ignored {}\n*/</span>')
  expect(html).toContain('class="syntax-keyword">public')
  expect(html).toContain('導入手順')
  expect(html).toContain('検証手順')
  expect(html).not.toMatch(/style="/)
})

it('renders the third tab with the project guide and Web ZIP action', () => {
  initial.studio = { ...studio, tab: 2 }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html.match(/role="tab"/g)).toHaveLength(10)
  expect(html).toContain('プロジェクト生成')
  expect(html).toContain('README.md')
  expect(html).toContain('Assets/VRForge/RigSetup.cs')
  expect(html).toContain('Quest 3')
  expect(html).toContain('ZIP ダウンロード')
  expect(html).not.toContain('フォルダに書き出す')
})

it('renders the fourth tab with offline preview and recording exports', () => {
  initial.studio = { ...studio, tab: 3 }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html.match(/role="tab"/g)).toHaveLength(10)
  expect(html).toContain('仮想入力 / VMC')
  expect(html).toContain('/VMC/Ext/Root/Pos')
  expect(buttonTag(html, '1 回送信')).toContain('disabled')
  for (const label of ['ループ再生', 'CSV 保存', 'JSON 保存']) {
    expect(buttonTag(html, label)).toBeDefined()
    expect(buttonTag(html, label)).not.toContain('disabled')
  }
})

it('renders the sixth tab with a focusable radar and export controls without browser audio', () => {
  initial.studio = { ...studio, tab: 5 }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html.match(/role="tab"/g)).toHaveLength(10)
  expect(html).toMatch(/aria-selected="true"[^>]*>音響・触覚</)
  expect(html).toMatch(/<svg[^>]*tabindex="0"[^>]*矢印キー/i)
  expect(html).toContain('距離減衰カーブ')
  for (const label of ['試聴開始', 'ハプティクス', 'コピー', 'ファイル保存']) expect(buttonTag(html, label)).toBeDefined()
})

it('renders the initial hand tracking exit margin', () => {
  initial.studio = { ...studio, tab: 6 }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html).toContain('<dt>Exit までの余裕</dt><dd>+<span class="num">22</span> mm</dd>')
})

it('renders the haptic editor and blocks exporting an empty draft', () => {
  const sensory = { ...initialSensory, mode: 'haptics' as const }
  initial.studio = { ...studio, tab: 5, sensory }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html).toContain('振動エンベロープ')
  expect(html).toContain('警告パルス')
  expect(html).toContain('Feedback.haptic')
  expect(html).not.toContain('試聴開始')
  expect(buttonTag(html, 'ファイル保存')).not.toContain('disabled')
  initial.studio = { ...studio, tab: 5, sensory: { ...sensory, drafts: { 'ui-click': [] } } }
  const empty = renderToStaticMarkup(<StudioView />)
  expect(buttonTag(empty, '追加')).not.toContain('disabled')
  for (const label of ['コピー', 'ファイル保存']) expect(buttonTag(empty, label)).toContain('disabled')
})

it('renders the eighth tab with the Quest gate, workflow preview and export actions', () => {
  initial.studio = { ...studio, tab: 7 }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html.match(/role="tab"/g)).toHaveLength(10)
  expect(html).toMatch(/aria-selected="true"[^>]*>XR 回帰 CI</)
  expect(html).toContain('Quest 3 Unity VRC ゲート')
  expect(html).toContain('1.89')
  expect(html).toContain('actions/checkout')
  for (const label of ['xr-preflight-ci.yml', 'check_xr_budget.py', 'xr-budget.config.json', 'コピー', 'ファイル保存', 'ZIP 保存']) {
    expect(buttonTag(html, label)).toBeDefined()
  }
})

it('opens the tenth tab with the texture canvas and all five asset modes', () => {
  initial.studio = { ...studio, tab: 9 }
  const html = renderToStaticMarkup(<StudioView />)
  expect(html.match(/role="tab"/g)).toHaveLength(10)
  expect(html).toMatch(/aria-selected="true"[^>]*>VRChat・Unity 素材</)
  expect(buttonTag(html, 'テクスチャ・アイコン')).toContain('aria-pressed="true"')
  for (const mode of ['アバターギミック', 'ワールド・Unity 素材', '3D プロップ GLB', 'アバターランク診断・最適化']) {
    expect(buttonTag(html, mode)).toContain('aria-pressed="false"')
  }
  expect(html).toContain('<canvas')
  expect(html).toContain('Arctic_Steel.png')
  expect(buttonTag(html, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  expect(buttonTag(html, 'PNG 保存')).toBeDefined()
})

it('blocks invalid and over-budget avatar bundles before generation', () => {
  const spec = AVATAR_GIMMICK_PRESETS[0]
  const item = spec.items[0]
  const valid = renderToStaticMarkup(<AvatarEditor input={spec} change={() => {}} />)
  expect(buttonTag(valid, 'OSC ライブテストへ送る')).toMatch(/^<button(?![^>]*disabled)/)
  expect(valid).toContain('9 / 256 bit')
  expect(valid).toContain('_SetupEditor.cs')
  expect(buttonTag(valid, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  expect(buttonTag(valid, 'ZIP 保存')).not.toContain('disabled')
  const over = Array.from({ length: 33 }, (_, i) => ({ ...item, id: String(i), paramName: 'P' + i }))
  for (const items of [[{ ...item, targetPath: '' }], over]) {
    const html = renderToStaticMarkup(<AvatarEditor input={{ ...spec, items }} change={() => {}} />)
    expect(html).toContain('role="alert"')
    expect(html).not.toContain('<pre')
    for (const label of ['コピー', 'コード保存', 'ZIP 保存', '.unitypackage 保存', 'OSC ライブテストへ送る']) expect(buttonTag(html, label)).toContain('disabled')
  }
})

it('previews world maps, shader and scripts and the prop geometry and setup', () => {
  const world = renderToStaticMarkup(<WorldEditor input={WORLD_PACK_PRESETS[2]} change={() => {}} />)
  expect(buttonTag(world, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  expect(buttonTag(world, '3D Lab で PBR 試着')).toMatch(/^<button(?![^>]*disabled)/)
  expect(world.match(/<canvas/g)).toHaveLength(3)
  for (const name of ['_Stereo.shader', '_Gimmick.cs', '_Import.cs', 'README_World_Pack.md']) expect(world).toContain(name)
  const prop = renderToStaticMarkup(<PropEditor input={PROP_GLB_PRESETS[3]} change={() => {}} />)
  expect(buttonTag(prop, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  expect(buttonTag(prop, '3D Lab で 3D 試着')).toMatch(/^<button(?![^>]*disabled)/)
  expect(prop).toContain('<polygon')
  expect(prop.match(/type="range"/g)).toHaveLength(2)
  for (const name of ['_PrefabSetup.cs', 'README_Prop.md', 'GLB 保存', 'Quest Rank']) expect(prop).toContain(name)
})

it.each(VRCHAT_TEXTURE_PRESETS)('offers Lab try-on only for material textures ($kind)', input => {
  const html = renderToStaticMarkup(<Textures input={input} change={() => {}} />)
  const button = buttonTag(html, '3D Lab で試着')
  if (['world-pbr', 'matcap', 'toon-ramp'].includes(input.kind)) expect(button).toMatch(/^<button(?![^>]*disabled)/)
  else expect(button).toBeUndefined()
})

it('offers individual albedo and three-map ZIP exports for world PBR', () => {
  const input = VRCHAT_TEXTURE_PRESETS.find(p => p.kind === 'world-pbr')!
  const html = renderToStaticMarkup(<Textures input={input} change={() => {}} />)
  expect(html.match(/<canvas/g)).toHaveLength(3)
  expect(buttonTag(html, 'Albedo PNG 保存')).toBeDefined()
  expect(buttonTag(html, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  expect(buttonTag(html, 'PBR ZIP 保存')).toBeDefined()
})

it('renders both rank columns, a hidden picker and the optimizer exports', () => {
  const html = renderToStaticMarkup(<AvatarRankEditor input={AVATAR_RANK_PRESETS[0]} change={() => {}} />)
  expect(html).toMatch(/type="file"[^>]*hidden[^>]*accept=".glb,.vrm"/)
  expect(html).toContain('tabular-nums')
  expect(html).toContain('<th>PC</th><th>Quest</th>')
  expect(html.match(/scope="row"/g)).toHaveLength(11)
  expect(html).toContain('削減プラン')
  expect(html).toContain('_AvatarOptimizerEditor.cs')
  for (const label of ['GLB / VRM 読込', 'コピー', 'コード保存', 'ZIP 保存', '.unitypackage 保存']) {
    expect(buttonTag(html, label)).toMatch(/^<button(?![^>]*disabled)/)
  }
})

it('shows the session live pad only when populated on the OSC tab', () => {
  initial.studio = { ...studio, tab: 0 }
  expect(renderToStaticMarkup(<StudioView />)).not.toContain('アバターギミック ライブパッド')
  const [wardrobe, glow] = AVATAR_GIMMICK_PRESETS
  const items = [...wardrobe.items, ...glow.items,
    { ...wardrobe.items[0], id: 'large', paramName: 'Large', menuLabel: '追加衣装', optionCount: 9 }]
  initial.studio.oscGimmickPad = buildOscGimmickPad({ ...wardrobe, items })
  const html = renderToStaticMarkup(<StudioView />)
  for (const label of ['アバターギミック ライブパッド', wardrobe.avatarName, '初期値へ全リセット', 'クリア',
    'プレビュー', 'type="range"', 'step="0.01"', '0.50', '<select aria-label="追加衣装"', 'value="8"'])
    expect(html).toContain(label)
  for (const item of items) expect(html).toContain('/avatar/parameters/' + item.paramName)
  expect(buttonTag(html, 'OFF')).toContain('aria-pressed="false"')
  expect(buttonTag(html, '>0<')).toContain('aria-pressed="true"')
})

it('reopens the builder draft when returning from OSC', () => {
  initial.studio = { ...studio, tab: 9, avatarGimmickDraft: { ...AVATAR_GIMMICK_PRESETS[1], avatarName: 'TestDraft' } }
  const html = renderToStaticMarkup(<StudioView />)
  expect(buttonTag(html, 'アバターギミック')).toContain('aria-pressed="true"')
  expect(html).toContain('TestDraft_SetupEditor.cs')
  expect(html).toContain('Tail')
})

it('renders UdonSharp controls, diagnostics and bundle actions for each template', () => {
  for (const input of UDON_PRESETS) {
    const html = renderToStaticMarkup(<UdonEditor input={input} change={() => {}} />)
    for (const text of ['テンプレート', 'Quest 互換', '推定同期量', '_UdonSetupEditor.cs', '_UdonConfig.json'])
      expect(html).toContain(text)
    for (const label of ['.unitypackage 保存', 'ZIP 保存']) expect(buttonTag(html, label)).toBeDefined()
  }
})
