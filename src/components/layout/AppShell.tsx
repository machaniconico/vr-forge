import {
  Box,
  Calculator,
  PanelsTopLeft,
  Terminal,
  BookOpen,
  BriefcaseBusiness,
  Glasses,
  Bot,
  Headset,
} from 'lucide-react'
import { type ReactNode, useEffect } from 'react'
import { HEADSETS, type HeadsetId } from '@/core/headsets'
import { calculateReadiness } from '@/core/readiness'
import { useAppStore } from '@/store/useAppStore'
import { listenOscMessages } from '@/lib/tauriBridge'
import { app, useKey, hub, fail, digits } from '../ui/common'
export const pages = [
  ['dashboard', 'Dashboard', PanelsTopLeft],
  ['calculators', 'Calculators', Calculator],
  ['lab', '3D Lab', Box],
  ['studio', 'Tool Studio', Terminal],
  ['academy', 'Academy', BookOpen],
  ['portfolio', 'Portfolio', BriefcaseBusiness],
] as const
export function AppShell({ children }: { children: ReactNode }) {
  const s = useAppStore(),
    score = calculateReadiness(s).score
  useKey((e) => {
    if (e.ctrlKey && /^[1-6]$/.test(e.key)) {
      e.preventDefault()
      s.setActiveTab(pages[+e.key - 1][0])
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
    <div className="flex h-dvh">
      <nav aria-label="ワークスペース" className="bg-card w-[56px] xl:w-[200px] shrink-0 border-r">
        <div className="row h-[64px] px-[18px] mb-4">
          <Glasses style={{ width: 20, height: 20 }} />
          <h1 className="wide whitespace-nowrap">VR Forge</h1>
        </div>
        {pages.map(([id, name, Icon], i) => (
          <button
            key={id}
            title={name + ' (Ctrl+' + (i + 1) + ')'}
            aria-label={name}
            aria-current={s.activeTab === id ? 'page' : undefined}
            className="list h-[46px] !px-[18px] !gap-2 !text-[14px]"
            onClick={() => s.setActiveTab(id)}
          >
            <Icon style={{ width: 20, height: 20 }} />
            <span className="wide">{digits(name)}</span>
            <kbd className="wide ml-auto num">Ctrl+{i + 1}</kbd>
          </button>
        ))}
      </nav>
      <div className="column flex-1">
        <header className="row shrink-0 h-[40px] bg-card px-4 border-b text-[13px] text-muted-foreground">
          <Headset />
          <select
            aria-label="共有ヘッドセット"
            className="num"
            value={s.selectedHeadsetId}
            onChange={(e) => s.selectHeadset(e.target.value as HeadsetId)}
          >
            {HEADSETS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
          <span className="ml-auto">就職準備度</span>
          <span className="num text-foreground min-w-[4ch]">{score}%</span>
          <span className="border-l pl-4">作品</span>
          <span className="num text-foreground">{s.artifacts.filter((a) => !a.isSample).length}</span>
          <span className="row border-l px-4">
            <span
              className={'rounded-full size-2 ' + (s.oscListening ? 'bg-success' : 'bg-muted-foreground')}
            />
            OSC {s.oscListening ? '待受中' : '停止中'}
          </span>
          <button className="text-foreground" onClick={() => hub()}>
            <Bot />
            AI Engine Hub
          </button>
        </header>
        <main key={s.activeTab} className="workspace">
          {children}
        </main>
      </div>
    </div>
  )
}
