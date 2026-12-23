import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { CodeHighlight, highlightTokens } from './CodeHighlight'

it.each(['md', 'markdown'])('keeps %s prose intact and enables wrapping', language => {
  const code = 'Unity 6 / Quest 3\nXR Plug-in 2023.1 <example>'
  expect(highlightTokens(code, language)).toEqual([{ text: code }])
  const preview = renderToStaticMarkup(<CodeHighlight language={language} code={code} />)
  expect(preview).toContain('data-markdown="true"')
  expect(preview).toContain('XR Plug-in 2023.1 &lt;example&gt;')
  expect(preview).not.toContain('syntax-')
})

it('still highlights source files', () => {
  expect(highlightTokens('int rate = 90;', 'csharp')).toContainEqual({ text: '90', kind: 'number' })
})
