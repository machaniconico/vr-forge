import { Box, Smartphone, Calculator, PanelsTopLeft, Terminal, BookOpen, BriefcaseBusiness, Bot, Headset, Search, ArrowLeft, BookMarked } from 'lucide-react'
import { type ReactNode, useContext, useEffect, useState } from 'react'
import { getHeadset, HEADSETS, type HeadsetId } from '@/core/headsets'
import { WORKSPACES, workspaceName, type NavGroup } from '@/data/catalog'
import { PROJECTS, projectLink } from '@/data/projects'
import type { WorkspaceTab } from '@/data/curriculum'
import { useAppStore } from '@/store/useAppStore'
import { getPlatformCapabilities, getSystemTelemetry, inspectOpenXrRuntime, listenOscMessages } from '@/lib/tauriBridge'
import { DesktopEnvironmentContext, type DesktopEnvironment } from '@/lib/desktopEnvironment'
import { app, useKey, hub, fail, digits, palette, openGlossaryDrawer, isGlossaryShortcut } from '../ui/common'
import { CommandPalette } from '../ui/CommandPalette'
import { StatusIndicator } from '../instruments/StatusIndicator'
import { BrandMark } from './BrandMark'

const icons: Readonly<Record<WorkspaceTab, typeof Box>> = {
  dashboard: PanelsTopLeft,
  calculators: Calculator,
  lab: Box,
  studio: Terminal,
  devices: Smartphone,
  academy: BookOpen,
  portfolio: BriefcaseBusiness,
}
const groups: readonly NavGroup[] = ['WORKSPACE', 'ENGINEERING', 'CAREER']

function Navigation() {
  const activeTab = useAppStore((s) => s.activeTab)
  const setActiveTab = useAppStore((s) => s.setActiveTab)
  return (
    <nav aria-label="ワークスペース" className="w-[56px] xl:w-[200px] shrink-0 border-r overflow-y-auto">
      <div className="row h-[44px] px-[17px] border-b mb-2">
        <BrandMark />
        <span className="wide whitespace-nowrap font-semibold text-[16px]">VR Forge</span>
      </div>
      {groups.map((group) => (
        <div key={group} role="group" aria-label={group}>
          <div aria-hidden className="wide px-[18px] pt-3 pb-1 text-[12px] tracking-[0.08em] text-text-tertiary">
            {group}
          </div>
          {group !== 'WORKSPACE' && <div aria-hidden className="compact mx-3 my-2 border-t" />}
          {WORKSPACES.map((item, i) => {
            if (item.group !== group) return null
            const Icon = icons[item.id]
            return (
              <button
                key={item.id}
                title={item.name + ' (Ctrl+' + (i + 1) + ')'}
                aria-label={item.name}
                aria-current={activeTab === item.id ? 'page' : undefined}
                className="list h-[40px] !px-[18px] !gap-2 !text-[14px] !py-0"
                onClick={() => setActiveTab(item.id)}
              >
                <Icon style={{ width: 20, height: 20 }} />
                <span className="wide whitespace-nowrap">{digits(item.name)}</span>
                <kbd className="wide ml-auto num !text-[12px] !text-text-tertiary">{i + 1}</kbd>
              </button>
            )
          })}
        </div>
      ))}
    </nav>
  )
}

function TopBar() {
  const activeTab = useAppStore((s) => s.activeTab)
  const headsetId = useAppStore((s) => s.selectedHeadsetId)
  const selectHeadset = useAppStore((s) => s.selectHeadset)
  const listening = useAppStore((s) => s.oscListening)
  return (
    <header className="row shrink-0 h-[44px] px-4 xl:px-5 border-b text-[13px] text-muted-foreground">
      <h1 className="text-foreground whitespace-nowrap truncate">{workspaceName(activeTab)}</h1>
      <div className="row ml-auto">
        <label>
          <Headset aria-hidden />
          <span className="sr-only">共有ヘッドセット</span>
          <select className="num" value={headsetId} onChange={(e) => selectHeadset(e.target.value as HeadsetId)}>
            {HEADSETS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}{'isEstimated' in h && h.isEstimated ? ' ［推定］' : ''}
              </option>
            ))}
          </select>
        </label>
        <button aria-keyshortcuts="Control+K" onClick={() => palette()}>
          <Search aria-hidden />
          <span className="wide">検索と操作</span>
          <kbd>Ctrl+K</kbd>
        </button>
        <StatusIndicator tone={listening ? 'ok' : 'off'}>OSC {listening ? '待受中' : '停止'}</StatusIndicator>
        <button aria-keyshortcuts="Control+Shift+D" title="単語辞書 (Ctrl+Shift+D)" onClick={() => openGlossaryDrawer()}>
          <BookMarked aria-hidden />
          <span className="max-[1080px]:sr-only">単語辞書</span>
        </button>
        <button className="text-foreground" onClick={() => hub()}>
          <Bot aria-hidden />
          AI Engine Hub
        </button>
      </div>
    </header>
  )
}

function StatusBar() {
  const name = useAppStore((s) => getHeadset(s.selectedHeadsetId, s.customHeadset).name)
  const listening = useAppStore((s) => s.oscListening)
  const persistence = useAppStore((s) => s.persistenceStatus)
  const unsaved = useAppStore((s) => s.unsaved)
  const native = getPlatformCapabilities().oscUdp
  const { runtime } = useContext(DesktopEnvironmentContext)
  return (
    <footer
      aria-label="ステータス"
      className="row shrink-0 h-[26px] px-4 border-t text-[12px] text-muted-foreground gap-4 overflow-hidden"
    >
      <span className="whitespace-nowrap">{digits(name)} (プリセット)</span>
      <StatusIndicator tone={runtime?.name ? 'ok' : 'off'}>
        <span className="max-w-52 truncate sm:max-w-64" title={runtime?.name ?? undefined}>
          OpenXR {runtime?.name ?? (runtime === undefined ? '未確認' : '検知不可')}
        </span>
      </StatusIndicator>
      <StatusIndicator tone={listening ? 'ok' : 'off'}>
        {native ? 'OSC ' + (listening ? '待受中' : '停止') : 'OSC はデスクトップ版のみ'}
      </StatusIndicator>
      <span className="ml-auto" role="status">
        {persistence === 'error' ? (
          <StatusIndicator tone="error">保存エラー</StatusIndicator>
        ) : persistence === 'loading' ? (
          <StatusIndicator tone="off">読み込み中</StatusIndicator>
        ) : unsaved ? (
          <StatusIndicator tone="warn">未保存の変更</StatusIndicator>
        ) : (
          <StatusIndicator tone="ok">保存済み</StatusIndicator>
        )}
      </span>
    </footer>
  )
}

function ProjectReturn() {
  const id = useAppStore((s) => s.activeProjectId)
  const panel = useAppStore((s) => s.academyPanel)
  const tab = useAppStore((s) => s.activeTab)
  const project = PROJECTS.find((item) => item.id === id)
  if (!project || tab === 'dashboard' || (tab === 'academy' && panel === 'projects')) return null
  return (
    <div className="row shrink-0 flex-wrap border-b px-4 py-1">
      <button onClick={() => app().openDeepLink(projectLink(project.id))}>
        <ArrowLeft aria-hidden /> 実践課題に戻る
      </button>
      <span className="text-muted-foreground">{project.title}</span>
      <button className="ml-auto" onClick={() => app().setActiveProject(null)}>課題を閉じる</button>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const activeTab = useAppStore((s) => s.activeTab)
  const navSeq = useAppStore((s) => s.navSeq)
  const [environment, setEnvironment] = useState<DesktopEnvironment>({})
  useEffect(() => {
    if (!getPlatformCapabilities().openXrRuntime) return
    let active = true
    void inspectOpenXrRuntime().catch(() => null).then((runtime) => {
      if (active) setEnvironment((value) => ({ ...value, runtime }))
    })
    return () => { active = false }
  }, [])
  useEffect(() => {
    if (activeTab !== 'dashboard' || !getPlatformCapabilities().systemTelemetry) return
    let active = true
    void getSystemTelemetry().catch(() => null).then((telemetry) => {
      if (active) setEnvironment((value) => ({ ...value, telemetry }))
    })
    return () => { active = false }
  }, [activeTab])
  useKey((e) => {
    if (isGlossaryShortcut(e)) {
      e.preventDefault()
      if (!e.repeat) openGlossaryDrawer()
      return
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return
    if (/^[1-7]$/.test(e.key)) {
      e.preventDefault()
      app().setActiveTab(WORKSPACES[+e.key - 1].id)
    } else if (e.key.toLowerCase() === 'k') {
      e.preventDefault()
      palette()
    }
  })
  useEffect(() => {
    let active = true
    const sub = listenOscMessages((m) => {
      if (active) app().addOscLog({ ...m, direction: 'receive' })
    }).catch(fail)
    return () => {
      active = false
      void sub.then((off) => off?.())
    }
  }, [])
  return (
    <DesktopEnvironmentContext value={environment}>
      <div className="column h-dvh">
        <div className="flex flex-1 min-h-0">
          <Navigation />
          <div className="column flex-1">
            <TopBar />
            <ProjectReturn />
            <main key={activeTab + ':' + navSeq} tabIndex={-1} className="workspace">
              {children}
            </main>
          </div>
        </div>
        <StatusBar />
        <CommandPalette />
      </div>
    </DesktopEnvironmentContext>
  )
}
