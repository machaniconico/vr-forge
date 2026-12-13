import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { AppShell } from '@/components/layout/AppShell'
import { projectLink } from '@/data/projects'
import { useAppStore } from '@/store/useAppStore'
import LearnView from '../LearnView'

const tabs = vi.hoisted(() => new Map<string, () => void>())
vi.mock('@/components/ui/common', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/components/ui/common')>()
  return {
    ...original,
    Tabs: (props: Parameters<typeof original.Tabs>[0]) => {
      props.names.forEach((name, index) => tabs.set(name, () => props.change(index)))
      return <original.Tabs {...props} />
    },
  }
})

const initial = useAppStore.getInitialState()
const defaults = { ...initial }
afterEach(() => {
  Object.assign(initial, defaults)
  useAppStore.setState(defaults, true)
  tabs.clear()
})

function render() {
  const state = useAppStore.getState()
  // Zustand reads getInitialState() for server rendering.
  Object.assign(initial, state)
  return renderToStaticMarkup(<AppShell>{state.activeTab === 'academy' && <LearnView />}</AppShell>)
}

it('hides ProjectReturn on manual entry to Projects and shows it again on manual exit', () => {
  const app = useAppStore.getState()
  app.setActiveProject('tile-fog')
  app.openDeepLink({ targetTab: 'lab', presetParams: { sceneId: 'gpu' } })
  expect(render()).toContain('実践課題に戻る')
  app.setActiveTab('academy')
  expect(render()).toContain('実践課題に戻る')

  tabs.get('実践課題')!()
  let html = render()
  expect(html).toContain('aria-label="実践課題一覧"')
  expect(html).not.toContain('実践課題に戻る')

  app.openDeepLink(projectLink('tile-fog'))
  html = render()
  expect(html).toContain('aria-label="実践課題一覧"')
  expect(html).not.toContain('実践課題に戻る')

  tabs.get('用語集')!()
  html = render()
  expect(html).toContain('aria-label="用語の詳細"')
  expect(html).toContain('実践課題に戻る')
})
