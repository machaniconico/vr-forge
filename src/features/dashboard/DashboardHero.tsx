import { useMemo } from 'react'
import { ArrowRight, Box, RotateCcw } from 'lucide-react'
import { NumericReadout } from '@/components/instruments/NumericReadout'
import { TemperGauge } from '@/components/instruments/TemperGauge'
import { app, digits, palette } from '@/components/ui/common'
import { Skeleton } from '@/components/ui/Skeleton'
import { getHeadset } from '@/core/headsets'
import type { NextAction } from '@/core/nextAction'
import { calculateFrameBudget, calculatePpd } from '@/core/optics'
import { nextRank, type calculateReadiness } from '@/core/readiness'
import { LESSON_INDEX as LESSONS } from '@/data/curriculumIndex'
import { INTERVIEW_DRILLS, QUIZZES } from '@/data/drills'
import { useAppStore } from '@/store/useAppStore'
import { HeroOpticsViewport } from './HeroOpticsViewport'

// 3D Lab の Stereo Frustum の初期値と同じ条件で描き、そのまま引き継ぐ
const IPD_MM = 64
const DISTANCE_M = 1.5

function OpticsStage() {
  const headsetId = useAppStore((s) => s.selectedHeadsetId)
  const custom = useAppStore((s) => s.customHeadset)
  const headset = useMemo(() => getHeadset(headsetId, custom), [headsetId, custom])
  const { width, height } = headset
  const known = width > 0 && height > 0 && headset.fovHorizontal > 0 && headset.fovVertical > 0
  const fovHorizontal = headset.fovHorizontal || 104
  const fovVertical = headset.fovVertical || 96
  const hz = headset.refreshRates.includes(90) ? 90 : headset.refreshRates[0]
  const ppd = known
    ? calculatePpd(width, height, headset.fovHorizontal, headset.fovVertical).average.toFixed(1)
    : '--'
  const open = () =>
    app().openDeepLink({
      targetTab: 'lab',
      presetParams: {
        sceneId: 'stereo',
        ipdMm: IPD_MM,
        distanceM: DISTANCE_M,
        horizontal: fovHorizontal,
        vertical: fovVertical,
      },
    })
  return (
    <section aria-label="光学ベンチ" className="hero-stage col-span-7">
      <HeroOpticsViewport
        fovHorizontal={fovHorizontal}
        fovVertical={fovVertical}
        distanceM={DISTANCE_M}
        ipdMm={IPD_MM}
      >
        {(pause) => (
          <>
            <div className="hud left-3 top-2">
              <NumericReadout
                label="PPD"
                value={ppd}
                unit="px/deg"
                note={headset.fovEstimated || headset.resolutionEstimated ? '推定' : undefined}
              />
            </div>
            <div className="hud right-3 top-2">
              <NumericReadout
                align="right"
                label="FOV H × V"
                value={known ? headset.fovHorizontal + ' × ' + headset.fovVertical : '--'}
                unit="deg"
                note={headset.fovEstimated ? '推定' : undefined}
              />
            </div>
            <div className="hud inset-x-0 top-2 text-center">
              <div className="text-[13px] font-medium">{digits(headset.name)}</div>
              <div className="hud-tag text-[12px] text-text-tertiary">模式図(眼間は拡大)</div>
            </div>
            <div className="absolute inset-x-3 bottom-2 flex items-end justify-between gap-2 pointer-events-none">
              <div className="flex gap-4">
                <NumericReadout label="リフレッシュ" value={hz ?? '--'} unit="Hz" />
                <NumericReadout
                  label="フレーム予算"
                  value={hz ? calculateFrameBudget(hz).frameMs.toFixed(2) : '--'}
                  unit="ms"
                />
              </div>
              <div className="row pointer-events-auto">
                {pause}
                <button onClick={open} title="同じヘッドセットと条件で Stereo Frustum を開く">
                  <Box />
                  3D Lab で同条件起動
                </button>
              </div>
              <NumericReadout align="right" label="IPD 設定" value={IPD_MM} unit="mm" />
            </div>
          </>
        )}
      </HeroOpticsViewport>
    </section>
  )
}

function CommandCenter({
  readiness,
  action,
  loading,
}: {
  readiness: ReturnType<typeof calculateReadiness>
  action: NextAction
  loading: boolean
}) {
  const { score, rank, skills } = readiness
  const next = nextRank(score)
  const counters = [
    ['レッスン', skills.reduce((sum, k) => sum + k.completedLessons, 0), LESSONS.length],
    ['クイズ', skills.reduce((sum, k) => sum + k.correctQuizzes, 0), QUIZZES.length],
    ['面接演習', skills.reduce((sum, k) => sum + k.correctDrills, 0), INTERVIEW_DRILLS.length],
  ] as const
  const run = () => {
    if (action.deepLink) app().openDeepLink(action.deepLink)
    else void app().savePersistence()
  }
  return (
    <section aria-label="コマンドセンター" className="panel hero-command col-span-5 column p-4 gap-3 overflow-auto">
      {loading ? (
        <>
          <Skeleton />
          <Skeleton />
        </>
      ) : (
        <>
          <div className="readiness">
            <div className="readiness-score">
              <h2 className="text-[13px] text-muted-foreground font-medium">就職準備度</h2>
              <p className="whitespace-nowrap !leading-none mt-1">
                <span className="display">{score}</span>
                <span className="num text-muted-foreground"> / 100</span>
              </p>
            </div>
            <span className="readiness-rank num text-[18px] font-medium border border-border-strong rounded-[4px] px-2">
              Rank {rank}
            </span>
            <div className="readiness-gauge">
              <TemperGauge score={score} />
              <p className="text-[13px] text-muted-foreground !leading-[1.4]">
                {next ? digits(`あと ${next.points} 点で Rank ${next.rank}`) : '最高 Rank に到達しています'}
              </p>
            </div>
            <dl className="readiness-counters text-muted-foreground">
              {counters.map(([label, done, total]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd className="num text-foreground !leading-[1.4]">
                    {done}/{total}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="border-t pt-3 mt-auto">
            <span className="text-[12px] text-accent font-medium">次の一手</span>
            <h2 className="line-clamp-2">{digits(action.title)}</h2>
            <p className="text-[13px] text-muted-foreground truncate" title={action.reason}>
              {digits(action.reason)}
            </p>
          </div>
          <div className="row">
            <button className="primary flex-1 !min-h-[40px] !text-[14px]" onClick={run}>
              {action.kind === 'retry-save' ? <RotateCcw /> : <ArrowRight />}
              {action.actionLabel}
            </button>
            <button className="!min-h-[40px]" aria-label="検索と操作を開く" onClick={() => palette()}>
              <kbd>Ctrl+K</kbd>
            </button>
          </div>
        </>
      )}
    </section>
  )
}

export function DashboardHero(props: Parameters<typeof CommandCenter>[0]) {
  return (
    <div className="hero-row grid grid-cols-12 grid-rows-[minmax(0,1fr)] gap-3 xl:gap-4">
      <OpticsStage />
      <CommandCenter {...props} />
    </div>
  )
}
