import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { FilePickButton, Tabs } from '../common'

it('renders Japanese file picker controls and keeps the native input attributes', () => {
  const props = { label: 'ログファイル', accept: '.log,.txt', onFileChange: vi.fn() }
  const empty = renderToStaticMarkup(<FilePickButton {...props} />)
  expect(empty).toContain('未選択')
  expect(empty).toContain('ファイルを選択')
  expect(empty).toMatch(/<input[^>]*hidden=""[^>]*type="file"[^>]*accept="\.log,\.txt"/)

  const selected = renderToStaticMarkup(
    <FilePickButton {...props} fileName="quest.log" disabled aria-invalid aria-describedby="file-error" />,
  )
  expect(selected).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*aria-labelledby="([^"]+)"/)
  const nameId = selected.match(/<span id="([^"]+)" role="status"[^>]*>quest\.log<\/span>/)?.[1]
  expect(nameId).toBeDefined()
  expect(selected).toContain(`aria-describedby="${nameId} file-error" aria-invalid="true"`)
  const input = selected.match(/<input[^>]+>/)?.[0]
  expect(input).toContain('disabled=""')
  expect(input).toContain('aria-describedby="file-error"')
  expect(input).toContain('aria-invalid="true"')
})

it('renders Tabs without a ResizeObserver and preserves the selected tab and panel relationship', () => {
  const html = renderToStaticMarkup(
    <Tabs names={['概要', '詳細']} index={1} change={vi.fn()}>パネルの内容</Tabs>,
  )
  expect(html).toContain('class="tabs-bar" data-scroll-left="false" data-scroll-right="false"')
  expect(html).toContain('role="tablist" aria-label="概要 / 詳細"')
  const selected = html.match(/role="tab" id="([^"]+)" aria-controls="([^"]+)" aria-selected="true" tabindex="0">詳細/)
  expect(selected).not.toBeNull()
  expect(html).toContain('aria-selected="false" tabindex="-1">概要')
  expect(html).toContain(`role="tabpanel" id="${selected?.[2]}" aria-labelledby="${selected?.[1]}">パネルの内容`)
})
