import { useMemo } from 'react'
import { ArrowRight, CheckCircle, ChevronRight, Circle } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { ArcGauge } from '@/components/instruments/ArcGauge'
import { app, digits } from '@/components/ui/common'
import { InlineError } from '@/components/ui/InlineError'
import { RadarChart } from '@/components/ui/RadarChart'
import { Skeleton } from '@/components/ui/Skeleton'
import { nextAction } from '@/core/nextAction'
import { calculateReadiness, type SkillScore, type SubmissionCheck } from '@/core/readiness'
import { workspaceName } from '@/data/catalog'
import { LESSON_INDEX as LESSONS } from '@/data/curriculumIndex'
import { useAppStore } from '@/store/useAppStore'
import { DailyChallengeCard } from './DailyChallengeCard'
import { DashboardHero } from './DashboardHero'
import { DesktopEnvironmentPanel } from './DesktopEnvironmentPanel'
import { EvidenceCoveragePanel } from './EvidenceCoveragePanel'
import { LauncherRail } from './LauncherRail'
import { LearningMatrix } from './LearningMatrix'
import { RecentEvidenceStrip } from './RecentEvidenceStrip'
import { SnapshotDiffPanel } from './SnapshotDiffPanel'

function SubmissionChecklist({ checklist }: { checklist: readonly SubmissionCheck[] }) {
  const done = checklist.filter((c) => c.complete).length
  return (
    <section aria-labelledby="checklist-heading" className="panel col-span-7 pb-1">
      <div className="spread px-5 h-[44px]">
        <h2 id="checklist-heading">ポートフォリオ提出チェックリスト</h2>
        <ArcGauge value={done} max={checklist.length} label="提出チェック" size={36} />
      </div>
      {checklist.map((c) => (
        <button
          className="list check !px-5 !py-1 h-[38px]"
          key={c.id}
          onClick={() => app().openDeepLink(c.deepLink)}
        >
          {c.complete ? (
            <CheckCircle aria-label="完了" className="text-success" />
          ) : (
            <Circle aria-label="未完了" className="text-muted-foreground" />
          )}
          <span className="truncate">{digits(c.label)}</span>
          <small className="ml-auto whitespace-nowrap">{digits(workspaceName(c.deepLink.targetTab))}</small>
          <ChevronRight />
        </button>
      ))}
    </section>
  )
}

function Skills({
  skills,
  weakTracks,
  loading,
}: {
  skills: SkillScore[]
  weakTracks: SkillScore[]
  loading: boolean
}) {
  const completed = useAppStore((s) => s.completedLessonIds)
  return (
    <section aria-labelledby="skills-heading" className="panel px-4 py-3 col-span-5">
      <h2 id="skills-heading">スキルレーダー</h2>
      {loading ? (
        <Skeleton />
      ) : (
        <div className="flex flex-wrap items-start gap-3">
          <div className="flex-[2_1_220px] max-w-[260px] mx-auto">
            <RadarChart skills={skills} />
          </div>
          {weakTracks.length > 0 && (
            <div className="flex-[1_1_150px]">
              <h3 className="text-muted-foreground !text-[12px] mb-1">重点トラック</h3>
              {weakTracks.map((t) => (
                <button
                  className="list !px-2"
                  key={t.trackId}
                  onClick={() =>
                    app().openDeepLink({
                      targetTab: 'academy',
                      presetParams: {
                        track: t.trackId,
                        lesson:
                          LESSONS.find((l) => l.trackId === t.trackId && !completed.includes(l.id))?.id ??
                          t.trackId + '-1',
                      },
                    })
                  }
                >
                  {digits(t.label)}
                  <span className="num ml-auto">{t.score}</span>
                  <ArrowRight />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export default function DashboardView() {
  const input = useAppStore(
    useShallow((s) => ({
      completedLessonIds: s.completedLessonIds,
      completedProjectIds: s.completedProjectIds,
      quizAnswers: s.quizAnswers,
      drillAnswers: s.drillAnswers,
      artifacts: s.artifacts,
      snapshots: s.snapshots,
      benchmarks: s.benchmarks,
      profile: s.profile,
      persistenceError: s.persistenceError,
    })),
  )
  const loading = useAppStore((s) => s.persistenceStatus === 'loading')
  const readiness = useMemo(() => calculateReadiness(input), [input])
  const action = useMemo(() => nextAction(input), [input])
  return (
    <div className="scroll dashboard">
      <div className="max-w-[1440px] mx-auto stack !gap-3 xl:!gap-4 pb-5">
        {input.persistenceError && <InlineError message={input.persistenceError} retry={app().savePersistence} />}
        <DashboardHero readiness={readiness} action={action} loading={loading} />
        <LauncherRail checklist={readiness.checklist} />
        <div className="grid grid-cols-12 gap-3 xl:gap-4">
          <SubmissionChecklist checklist={readiness.checklist} />
          <Skills skills={readiness.skills} weakTracks={readiness.weakTracks} loading={loading} />
        </div>
        <RecentEvidenceStrip />
        <EvidenceCoveragePanel />
        <SnapshotDiffPanel readiness={readiness} />
        <div className="grid grid-cols-12 gap-3 xl:gap-4 items-start">
          <LearningMatrix />
          <DailyChallengeCard />
        </div>
        <DesktopEnvironmentPanel />
      </div>
    </div>
  )
}
