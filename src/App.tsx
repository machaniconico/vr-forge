import { errorMessage } from './core/display'
import { Component, lazy, Suspense, type ReactNode } from 'react'
import { AppShell } from './components/layout/AppShell'
import { AiDrawer } from './components/ai/AiDrawer'
import { ToastViewport } from './components/ui/ToastViewport'
import { Skeleton } from './components/ui/Skeleton'
import { useAppStore } from './store/useAppStore'
import Dashboard from './features/dashboard/DashboardView'
const views = {
  dashboard: Dashboard,
  calculators: lazy(() => import('./features/calculators/CalculatorsView')),
  lab: lazy(() => import('./features/lab/LabView')),
  studio: lazy(() => import('./features/studio/StudioView')),
  academy: lazy(() => import('./features/learn/LearnView')),
  portfolio: lazy(() => import('./features/portfolio/PortfolioView')),
}
class ErrorBoundary extends Component<{ children: ReactNode }> {
  state = { cause: '' }
  static getDerivedStateFromError(error: unknown) {
    const kind =
      error instanceof TypeError
        ? '画面データの型が正しくありません'
        : error instanceof RangeError
          ? '値が表示可能な範囲を超えています'
          : '画面の描画に失敗しました'
    return { cause: errorMessage(error, kind) }
  }
  async reset() {
    if (!window.confirm('保存している作品や学習履歴をすべて削除して初期化しますか？')) return
    try {
      await useAppStore.getState().resetWorkspace()
      window.location.reload()
    } catch (error) {
      this.setState({ cause: errorMessage(error, '初期化に失敗しました') })
    }
  }
  render() {
    if (!this.state.cause) return this.props.children
    return (
      <main className="grid min-h-screen place-items-center bg-background">
        <section className="panel stack p-6" role="alert">
          <h1>ワークスペースを表示できません</h1>
          <p className="text-destructive">{this.state.cause}</p>
          <div className="row">
            <button className="primary" onClick={() => window.location.reload()}>
              ワークスペースを再読み込み
            </button>
            <button className="text-destructive" onClick={() => void this.reset()}>
              初期化
            </button>
          </div>
        </section>
      </main>
    )
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <Workspace />
    </ErrorBoundary>
  )
}

function Workspace() {
  const View = views[useAppStore((s) => s.activeTab)]
  return (
    <>
      <AppShell>
        <Suspense fallback={<Skeleton />}>
          <View />
        </Suspense>
      </AppShell>
      <ToastViewport />
      <AiDrawer />
    </>
  )
}
