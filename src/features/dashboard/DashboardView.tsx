import { ArrowRight, CheckCircle, Circle, ChevronRight } from 'lucide-react'
import { RadarChart } from '@/components/ui/RadarChart'
import { Skeleton } from '@/components/ui/Skeleton'
import { InlineError } from '@/components/ui/InlineError'
import { digits } from '@/components/ui/common'
import { calculateReadiness } from '@/core/readiness'
import { LESSONS } from '@/data/curriculum'
import { useAppStore } from '@/store/useAppStore'
export default function DashboardView() {
  const s = useAppStore(),
    { score, rank, skills, weakTracks, checklist } = calculateReadiness(s),
    loading = s.persistenceStatus === 'loading'
  const empty =
    !s.completedLessonIds.length && !Object.keys(s.quizAnswers).length && !Object.keys(s.drillAnswers).length
  return (
    <div className="scroll pt-6 px-1">
      <div className="max-w-[1440px] mx-auto stack">
        <h1>Dashboard</h1>
        {s.persistenceError && <InlineError message={s.persistenceError} retry={s.savePersistence} />}
        <div className="grid grid-cols-12 gap-4 items-start">
          <div className="col-span-7 stack">
            <section className="panel pad stack">
              <div className="spread">
                <h2>就職準備度</h2>
                <span className="num border rounded-[4px] py-1 px-3">Rank {rank}</span>
              </div>
              {loading ? (
                <Skeleton />
              ) : (
                <>
                  <div>
                    <span className="num value">{score}</span>
                    <span className="num text-muted-foreground"> / 100</span>
                  </div>
                  <div className="flex gap-1" aria-hidden>
                    {Array.from({ length: 50 }, (_, i) => (
                      <span key={i} className="h-3 flex-1 bg-border">
                        <span
                          className="block bg-foreground h-full"
                          style={{ width: Math.min(100, Math.max(0, (score - i * 2) * 50)) + '%' }}
                        />
                      </span>
                    ))}
                  </div>
                  <div className="spread text-muted-foreground text-[13px]">
                    {['レッスン', '基礎クイズ', '面接演習'].map((label, i) => (
                      <span key={label}>
                        {label}{' '}
                        <span className="num text-foreground">
                          {skills.reduce(
                            (sum, k) => sum + [k.completedLessons, k.correctQuizzes, k.correctDrills][i],
                            0,
                          )}{' '}
                          / {i === 2 ? 12 : 24}
                        </span>
                      </span>
                    ))}
                  </div>
                </>
              )}
            </section>
            <section className="panel p-1">
              <div className="spread pad">
                <h2>ポートフォリオ提出チェックリスト</h2>
                <span className="num">
                  {checklist.filter((c) => c.complete).length} / {checklist.length}
                </span>
              </div>
              {checklist.map((c) => (
                <button
                  className="list check !px-5 !py-5 !text-[14px]"
                  key={c.id}
                  onClick={() => s.openDeepLink(c.deepLink)}
                >
                  {c.complete ? (
                    <CheckCircle aria-label="完了" className="text-success" />
                  ) : (
                    <Circle aria-label="未完了" className="text-muted-foreground" />
                  )}
                  <span>{digits(c.label)}</span>
                  <small className="ml-auto capitalize">{c.deepLink.targetTab}</small>
                  <ChevronRight />
                </button>
              ))}
            </section>
          </div>
          <section className="panel pad col-span-5 stack">
            <h2>スキルレーダー</h2>
            {loading ? <Skeleton /> : <RadarChart skills={skills} />}
            {!loading &&
              (empty ? (
                <button className="primary self-center" onClick={() => s.setActiveTab('academy')}>
                  最初のレッスンを開く
                  <ArrowRight />
                </button>
              ) : (
                weakTracks.length > 0 && (
                  <div className="border-t pt-4">
                    <h3>重点トラック</h3>
                    {weakTracks.map((t) => (
                      <button
                        className="list"
                        key={t.trackId}
                        onClick={() =>
                          s.openDeepLink({
                            targetTab: 'academy',
                            presetParams: {
                              track: t.trackId,
                              lesson:
                                LESSONS.find(
                                  (l) => l.trackId === t.trackId && !s.completedLessonIds.includes(l.id),
                                )?.id ?? t.trackId + '-1',
                            },
                          })
                        }
                      >
                        {t.label}
                        <span className="num ml-auto">{t.score} / 100</span>
                        <ArrowRight />
                      </button>
                    ))}
                  </div>
                )
              ))}
          </section>
        </div>
      </div>
    </div>
  )
}
