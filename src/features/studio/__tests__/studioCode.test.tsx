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
  expect(html.match(/role="tab"/g)).toHaveLength(4)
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
  expect(html.match(/role="tab"/g)).toHaveLength(4)
  expect(html).toContain('仮想入力 / VMC')
  expect(html).toContain('/VMC/Ext/Root/Pos')
  expect(buttonTag(html, '1 回送信')).toContain('disabled')
  for (const label of ['ループ再生', 'CSV 保存', 'JSON 保存']) {
    expect(buttonTag(html, label)).toBeDefined()
    expect(buttonTag(html, label)).not.toContain('disabled')
  }
})
