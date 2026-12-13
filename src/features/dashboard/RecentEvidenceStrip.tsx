import { useMemo } from 'react'
import { ArrowDown, Box, BriefcaseBusiness, Gauge } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { app, digits } from '@/components/ui/common'
import { formatTimestamp } from '@/core/display'
import { recentEvidence, type Evidence, type Reduction } from '@/core/evidence'
import { sceneNames, snapshotTitle } from '@/core/snapshots'
import type { DeepLink } from '@/data/curriculum'
import { useAppStore } from '@/store/useAppStore'

const kinds = {
  snapshot: { name: '撮影', icon: Box },
  benchmark: { name: 'ベンチマーク', icon: Gauge },
  artifact: { name: '自作作品', icon: BriefcaseBusiness },
} as const

function destination(item: Evidence): DeepLink {
  if (item.kind === 'artifact') return { targetTab: 'portfolio', presetParams: { artifactId: item.id } }
  if (item.kind === 'snapshot') {
    const { sceneId, params, headsetId } = item.snapshot
    return sceneNames.has(sceneId)
      ? { targetTab: 'lab', presetParams: { ...params, sceneId, headsetId } }
      : { targetTab: 'portfolio', presetParams: {} }
  }
  const holder = app().artifacts.find((a) => !a.isSample && a.benchmarkIds.includes(item.id))
  return holder
    ? { targetTab: 'portfolio', presetParams: { artifactId: holder.id } }
    : { targetTab: 'calculators', presetParams: { panel: 'frame-budget' } }
}

const title = (item: Evidence) =>
  item.kind === 'snapshot'
    ? (sceneNames.get(item.snapshot.sceneId) ?? snapshotTitle(item.snapshot))
    : item.kind === 'benchmark'
      ? item.benchmark.title
      : item.artifact.title

function Badge({ reduction }: { reduction: Reduction }) {
  return (
    <span
      className="inline-flex items-center gap-1 max-w-full text-success border border-success rounded-[4px] px-1.5 text-[12px]"
      title={`${reduction.metric}: ${reduction.before} から ${reduction.after}`}
    >
      <ArrowDown aria-hidden className="!size-3" />
      <span className="truncate">{digits(`${reduction.metric} ${reduction.percent}% 削減`)}</span>
    </span>
  )
}

export function RecentEvidenceStrip() {
  const input = useAppStore(
    useShallow((s) => ({ snapshots: s.snapshots, benchmarks: s.benchmarks, artifacts: s.artifacts })),
  )
  const items = useMemo(() => recentEvidence(input), [input])
  return (
    <section aria-labelledby="evidence-heading" className="panel">
      <h2 id="evidence-heading" className="px-5 py-3 border-b">
        最近の証拠
      </h2>
      {items.length ? (
        <ul className="grid grid-cols-2 xl:grid-cols-4">
          {items.map((item) => {
            const { name, icon: Icon } = kinds[item.kind]
            return (
              <li key={item.kind + item.id} className="border-r last:border-r-0">
                <button
                  className="list !flex-col !items-start !gap-1.5 h-full !px-4 !py-3"
                  onClick={() => app().openDeepLink(destination(item))}
                >
                  <span className="row !gap-1.5 text-[12px] text-muted-foreground">
                    <Icon />
                    {name}
                  </span>
                  {item.kind === 'snapshot' && item.snapshot.pngBase64 && (
                    <img
                      src={item.snapshot.pngBase64}
                      alt={item.snapshot.alt}
                      className="w-full h-[84px] object-cover rounded-[4px] border"
                    />
                  )}
                  <span className="line-clamp-2 font-medium">{digits(title(item))}</span>
                  {item.kind !== 'snapshot' && item.reduction && <Badge reduction={item.reduction} />}
                  <small className="num mt-auto">{formatTimestamp(item.at)}</small>
                </button>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="spread px-5 py-4">
          <span className="text-muted-foreground">撮影、ベンチマーク、自作作品はまだありません</span>
          <button onClick={() => app().openDeepLink({ targetTab: 'lab', presetParams: { sceneId: 'stereo' } })}>
            <Box />
            3D Lab で撮影する
          </button>
        </div>
      )}
    </section>
  )
}
