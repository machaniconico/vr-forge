import { useState } from 'react'
import { HEADSETS, type HeadsetProfile } from '@/core/headsets'
import { binocularField, headsetPpd } from '@/core/optics'
import { benchmarkSourceLabels, metricDeltas } from '@/core/benchmarks'
import { auditMetricLabels } from '@/core/comfort'
import { useAppStore } from '@/store/useAppStore'

function sector([a, b]: readonly [number, number], radius: number) {
  const point = (angle: number) => {
    const r = angle * Math.PI / 180
    return [180 + radius * Math.sin(r), 135 - radius * Math.cos(r)].map((n) => n.toFixed(2)).join(' ')
  }
  return `M180 135L${point(a)}A${radius} ${radius} 0 0 1 ${point(b)}Z`
}

export function OpticsCharts({ horizontal, separation, selected }: {
  horizontal: number; separation: number; selected: HeadsetProfile
}) {
  const fov = binocularField(horizontal, separation)
  const custom = useAppStore((s) => s.customHeadset)
  const profiles: readonly HeadsetProfile[] = HEADSETS.map((h) => h.id === selected.id ? selected : h.id === 'custom' && custom ? custom : h)
  const rows = profiles.map((h) => ({
    ...h, ppd: headsetPpd(h),
    pixels: h.width * h.height,
  }))
  const maxPpd = Math.max(1, ...rows.map((h) => h.ppd))
  const maxPixels = Math.max(1, ...rows.map((h) => h.pixels))
  return (
    <>
      <figure className="chart-section">
        <figcaption>水平視野と両眼の重複</figcaption>
        <svg className="fov-chart" viewBox={horizontal + separation <= 180 ? '60 14 240 132' : '60 14 240 210'} role="img"
          aria-label={`片眼 ${horizontal} 度、両眼重複 ${fov.overlapDegrees} 度`}>
          <line x1="180" x2="180" y1="16" y2="142" className="chart-axis" />
          <path d={sector(fov.left, 106)} className="fov-left" />
          <path d={sector(fov.right, 111)} className="fov-right" />
          {fov.overlap && <path d={sector(fov.overlap, 91)} className="fov-overlap" />}
        </svg>
        <div className="flex justify-center gap-4 text-sm flex-wrap">
          {[['左眼', 'fov-left'], ['右眼', 'fov-right'], ['両眼重複 ' + fov.overlapDegrees.toFixed(1) + '°', 'fov-overlap']].map(([name, style]) =>
            <span className="inline-flex items-center gap-1" key={name}>
              <svg width="20" height="12" aria-hidden><rect x="1" y="1" width="18" height="10"
                className={style} /></svg>{name}
            </span>)}
        </div>
        <small>片眼 {horizontal}°、眼軸の開き {separation}° のモデル</small>
      </figure>
      <section className="chart-section">
        <h3>ヘッドセット比較</h3>
        <table className="num headset-chart">
          <thead><tr><th scope="col">機種</th><th scope="col">平均 PPD</th><th scope="col">片眼解像度</th></tr></thead>
          <tbody>{rows.map((h) => <tr key={h.id} className={h.id === selected.id ? 'headset-current' : ''}>
            <th scope="row">{h.name}{h.isEstimated && <small className="ml-1 text-warning">推定</small>}</th>
            <td>{h.ppd ? <><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width={h.ppd / maxPpd * 100} height="6" className="chart-bar" /></svg>{h.ppd.toFixed(2)}</> : '未設定'}</td>
            <td>{h.pixels ? <><svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect width={h.pixels / maxPixels * 100} height="6" className="chart-budget" /></svg>{h.width} × {h.height}</> : '未設定'}</td>
          </tr>)}</tbody>
        </table>
      </section>
    </>
  )
}

export function FrameCharts({ cpu, gpu, compositor, budget }: { cpu: number; gpu: number; compositor: number; budget: number }) {
  const parallel = Math.max(cpu, gpu)
  const scale = Math.max(budget * 1.12, parallel + compositor)
  const x = (ms: number) => 115 + 310 * ms / scale
  const rows = [
    { label: 'CPU', start: 0, duration: cpu },
    { label: 'GPU', start: 0, duration: gpu },
    { label: 'コンポジター', start: parallel, duration: compositor },
  ]
  const utilization = (parallel + compositor) / budget * 100
  const percentageX = (percent: number) => 115 + 310 * percent / Math.max(112, utilization)
  return (
    <figure className="chart-section">
      <figcaption>CPU / GPU / コンポジターの並列モデル</figcaption>
      <svg className="instrument-wave" viewBox="0 0 470 153" role="img"
        aria-label={`CPU ${cpu.toFixed(2)} ms、GPU ${gpu.toFixed(2)} ms、コンポジター ${compositor.toFixed(2)} ms、目標 ${budget.toFixed(2)} ms`}>
        {rows.map(({ label, start, duration }, i) => <g key={label}>
          <text x="4" y={31 + i * 34}>{label}</text>
          <rect x={x(start)} y={18 + i * 34} width={x(duration) - x(0)} height="16" className={i === 1 ? 'chart-bar' : 'chart-budget'} />
        </g>)}
        <line x1={x(budget)} y1="12" x2={x(budget)} y2="111" className="chart-target" />
        <text x={x(budget)} y="125" textAnchor="middle">目標 {budget.toFixed(2)} ms</text>
        <text x="115" y="146">CPU {cpu.toFixed(2)} / GPU {gpu.toFixed(2)} / 合成 {compositor.toFixed(2)} ms</text>
      </svg>
      <svg className="instrument-wave" viewBox="0 0 470 66" role="img" aria-label={'予算使用率 ' + utilization.toFixed(1) + '%'}>
        <text x="4" y="30">予算使用率</text>
        <rect x="115" y="18" width={percentageX(utilization) - 115} height="16" className={utilization > 100 ? 'chart-over' : 'chart-bar'} />
        <line x1={percentageX(100)} y1="9" x2={percentageX(100)} y2="41" className="chart-target" />
        <text x={percentageX(100)} y="57" textAnchor="middle">目標 100%</text>
      </svg>
      <p className="num">使用率 {utilization.toFixed(1)}%{utilization > 100 && ' ・目標超過 ' + (utilization - 100).toFixed(1) + '%'}</p>
    </figure>
  )
}
const number = (v?: number) => v === undefined ? '未記録' : Number(v.toFixed(4)).toLocaleString('ja-JP')

export function SavedBenchmarks({ category }: { category: string }) {
  const records = useAppStore((s) => s.benchmarks).filter((record) => record.category === category).reverse()
  const [afterId, chooseAfter] = useState('')
  const [beforeId, chooseBefore] = useState('')
  const record = records.find(({ id }) => id === afterId) ?? records[0]
  const baseline = records.find(({ id }) => id === beforeId && id !== record?.id)
  const label = (key: string) => Object.hasOwn(auditMetricLabels, key) ? auditMetricLabels[key as keyof typeof auditMetricLabels] : key
  const normalize = (metrics: Record<string, number>) => Object.fromEntries(Object.entries(metrics).map(([key, value]) =>
    [['GPU ms', 'gpuMs'].includes(key) ? 'GPU 時間 ms' : ['CPU ms', 'cpuMs'].includes(key) ? 'CPU 時間 ms' : label(key), value]))
  return <section className="chart-section stack">
    <h3>保存済みベンチマークの差分</h3>
    {!record ? <p className="text-muted-foreground">この計算機の保存データはありません。</p> : <>
      <label className="field">比較対象<select value={record.id} onChange={(e) => chooseAfter(e.target.value)}>
        {records.map((r) => <option key={r.id} value={r.id}>{r.title} / {new Date(r.createdAt).toLocaleString('ja-JP')} / {r.source ? benchmarkSourceLabels[r.source] : '計測元未記録'}</option>)}
      </select></label>
      <label className="field">基準<select value={baseline?.id ?? ''} onChange={(e) => chooseBefore(e.target.value)}>
        <option value="">比較対象の Before 値</option>
        {records.filter((r) => r.id !== record.id).map((r) => <option key={r.id} value={r.id}>{r.title} / {new Date(r.createdAt).toLocaleString('ja-JP')} / {r.source ? benchmarkSourceLabels[r.source] : '計測元未記録'}</option>)}
      </select></label>
      {record.source === 'model-audit' && <p className="text-muted-foreground">{record.notes}</p>}
      {baseline && baseline.source !== record.source && <p className="text-warning">比較する記録の計測元が異なります。</p>}
      <table className="num"><thead><tr>{['指標', '基準', '比較対象', '差分'].map((l) => <th key={l} scope="col">{l}</th>)}</tr></thead>
        <tbody>{metricDeltas(normalize(baseline?.afterMetrics ?? record.beforeMetrics), normalize(record.afterMetrics)).map((r) =>
          <tr key={r.label}><th scope="row">{label(r.label)}</th><td>{number(r.before)}</td><td>{number(r.after)}</td>
            <td>{r.delta === undefined ? '比較不可' : (r.delta > 0 ? '+' : '') + number(r.delta)}</td></tr>)}</tbody>
      </table>
    </>}
  </section>
}
