import { errorMessage } from './core/display'
import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react'
import { AppShell } from './components/layout/AppShell'
import { AiDrawer } from './components/ai/AiDrawer'
import { GlossaryDrawer } from './components/ui/GlossaryDrawer'
import { ToastViewport } from './components/ui/ToastViewport'
import { Skeleton } from './components/ui/Skeleton'
import { ConfirmDialog } from './components/ui/ConfirmDialog'
import { useAppStore } from './store/useAppStore'
import { listenWorkspaceHistory } from './store/workspaceRoute'
import Dashboard from './features/dashboard/DashboardView'
const views = {
  dashboard: Dashboard,
  calculators: lazy(() => import('./features/calculators/CalculatorsView')),
  lab: lazy(() => import('./features/lab/LabView')),
  studio: lazy(() => import('./features/studio/StudioView')),
  devices: lazy(() => import('./features/devices/DevicesView')),
  academy: lazy(() => import('./features/learn/LearnView')),
  portfolio: lazy(() => import('./features/portfolio/PortfolioView')),
}
class ErrorBoundary extends Component<{ children: ReactNode }> {
  state = { cause: '', confirming: false }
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
    this.setState({ confirming: false })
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
      <main className="grid min-h-screen place-items-center bg-surface-1">
        <section className="panel stack p-6" role="alert">
          <h1>ワークスペースを表示できません</h1>
          <p className="text-destructive">{this.state.cause}</p>
          <div className="row">
            <button className="primary" onClick={() => window.location.reload()}>
              ワークスペースを再読み込み
            </button>
            <button className="destructive" onClick={() => this.setState({ confirming: true })}>
              初期化
            </button>
          </div>
        </section>
        {this.state.confirming && (
          <ConfirmDialog
            title="すべてのデータを初期化しますか？"
            description="保存している作品と学習履歴がすべて削除され、元に戻せません。"
            actionLabel="すべて削除して初期化"
            close={() => this.setState({ confirming: false })}
            confirm={() => void this.reset()}
          />
        )}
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
  useEffect(() => listenWorkspaceHistory(useAppStore.getState().restoreTab), [])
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
      <GlossaryDrawer />
    </>
  )
}
