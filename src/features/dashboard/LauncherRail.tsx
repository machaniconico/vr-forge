import { useContext, type ReactNode } from 'react'
import { BookOpen, Box, BriefcaseBusiness, Calculator, Smartphone, Terminal } from 'lucide-react'
import { DesktopEnvironmentContext } from '@/lib/desktopEnvironment'
import { getPlatformCapabilities } from '@/lib/tauriBridge'
import { useShallow } from 'zustand/react/shallow'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, digits } from '@/components/ui/common'
import type { SubmissionCheck } from '@/core/readiness'
import { sceneNames } from '@/core/snapshots'
import { CALCULATOR_PANELS, workspaceName } from '@/data/catalog'
import { LESSON_INDEX as LESSONS, type DeepLink } from '@/data/curriculumIndex'
import { useAppStore } from '@/store/useAppStore'

interface Segment {
  link: DeepLink
  icon: typeof Box
  state: ReactNode
  detail: string
  thumbnail?: { src: string; alt: string }
}

export function LauncherRail({ checklist }: { checklist: readonly SubmissionCheck[] }) {
  const s = useAppStore(
    useShallow((state) => ({
      benchmarks: state.benchmarks,
      snapshots: state.snapshots,
      artifacts: state.artifacts,
      completedLessonIds: state.completedLessonIds,
      oscListening: state.oscListening,
      recent: state.recent,
    })),
  )
  const { runtime } = useContext(DesktopEnvironmentContext)
  const { oscUdp: native, adbDeviceHub } = getPlatformCapabilities()
  const panel =
    CALCULATOR_PANELS.find((item) => item.id === s.recent.calculatorsPanel) ?? CALCULATOR_PANELS[0]
  const shots = s.snapshots.filter((shot) => shot.sceneId !== 'external')
  const latestShot = shots.reduce<(typeof shots)[number] | undefined>(
    (latest, shot) => (!latest || shot.capturedAt > latest.capturedAt ? shot : latest),
    undefined,
  )
  const sceneId = s.recent.labScene ?? (latestShot && sceneNames.has(latestShot.sceneId) ? latestShot.sceneId : 'stereo')
  const lesson = LESSONS.find((item) => !s.completedLessonIds.includes(item.id))
  const own = s.artifacts.filter((item) => !item.isSample)
  const work = own.find((item) => item.id === s.recent.artifactId) ?? own[0]
  const done = LESSONS.filter((item) => s.completedLessonIds.includes(item.id)).length

  const segments: Segment[] = [
    {
      link: { targetTab: 'calculators', presetParams: { panel: panel.id } },
      icon: Calculator,
      state: digits(`保存 ${s.benchmarks.length} 件`),
      detail: panel.name,
    },
    {
      link: { targetTab: 'lab', presetParams: { sceneId } },
      icon: Box,
      state: digits(`撮影 ${shots.length} 件`),
      detail: sceneId === 'vr-color-lab' ? 'VR カラー・OLED'
        : sceneId === 'texture-budget' ? 'テクスチャ圧縮・VRAM' : sceneNames.get(sceneId) ?? 'Stereo Frustum',
      thumbnail: latestShot?.pngBase64 ? { src: latestShot.pngBase64, alt: latestShot.alt } : undefined,
    },
    {
      link: { targetTab: 'studio', presetParams: { panel: 'osc' } },
      icon: Terminal,
      state: (
        <StatusIndicator tone={s.oscListening ? 'ok' : 'off'}>
          {native ? 'OSC ' + (s.oscListening ? '待受中' : '停止中') : 'OSC テスター'}
        </StatusIndicator>
      ),
      detail: native ? 'UDP 送受信' : 'デスクトップ版で UDP',
    },
    {
      link: { targetTab: 'devices', presetParams: {} },
      icon: Smartphone,
      state: (
        <StatusIndicator tone={adbDeviceHub && runtime?.name ? 'ok' : 'off'}>
          {adbDeviceHub
            ? `OpenXR ${runtime?.name ? '検出' : runtime === undefined ? '未確認' : '未検出'}`
            : 'Web プレビュー'}
        </StatusIndicator>
      ),
      detail: adbDeviceHub ? '実機操作対応（ADB）' : 'デスクトップ版のみ',
    },
    {
      link: { targetTab: 'academy', presetParams: lesson ? { lesson: lesson.id } : {} },
      icon: BookOpen,
      state: digits(`完了 ${done} / ${LESSONS.length}`),
      detail: lesson ? lesson.title : '全レッスン完了',
    },
    {
      link: { targetTab: 'portfolio', presetParams: work ? { artifactId: work.id } : {} },
      icon: BriefcaseBusiness,
      state: digits(`提出 ${checklist.filter((c) => c.complete).length} / ${checklist.length}`),
      detail: `自作 ${own.length} 件`,
    },
  ]

  return (
    <nav aria-label="ランチャー" className="panel launcher">
      {segments.map(({ link, icon: Icon, state, detail, thumbnail }) => (
        <button key={link.targetTab} onClick={() => app().openDeepLink(link)}>
          <span className="flex flex-col items-start min-w-0 flex-1">
            <span className="row !gap-1.5 text-[12px] text-muted-foreground max-w-full">
              <Icon />
              <span className="truncate">{digits(workspaceName(link.targetTab))}</span>
            </span>
            <span className="text-[15px] font-semibold whitespace-nowrap">{state}</span>
            <span className="text-[12px] text-text-tertiary truncate max-w-full">{digits(detail)}</span>
          </span>
          {thumbnail && (
            <img
              src={thumbnail.src}
              alt={thumbnail.alt}
              className="wide h-[56px] w-[72px] shrink-0 object-cover rounded-[4px] border"
            />
          )}
        </button>
      ))}
    </nav>
  )
}
