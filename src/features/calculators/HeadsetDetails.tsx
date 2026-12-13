import { TriangleAlert } from 'lucide-react'
import type { HeadsetProfile } from '@/core/headsets'

export function HeadsetDetails({ headset }: { headset: HeadsetProfile }) {
  const rows = [
    ['光学 / パネル', `${headset.optics} / ${headset.panel}`],
    ['視線追跡 / アプリ内 DFR', headset.id === 'custom' ? '未設定' :
      `${headset.eyeTracking ? 'あり' : 'なし'} / ${headset.dynamicFoveatedRendering ? '対応（描画経路に依存）' : headset.eyeTracking ? '未確認' : '非対応'}`],
    ['パススルー', headset.passthrough],
    ['SoC / ホスト', headset.socOrHost],
    ['開発時の予算目安', headset.memoryBudgetGb === null ? 'ホスト・設定による' :
      `${headset.memoryBudgetGb} GB / ${headset.recommendedDrawCalls} ドロー/フレーム`],
    ['実行環境', headset.runtime],
  ]
  return (
    <details className="pt-2 border-t">
      <summary>光学・ランタイム仕様</summary>
      <dl className="stack mt-2">
        {rows.map(([label, value]) => <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{value}</dd>
        </div>)}
        <div>
          <dt className="text-muted-foreground">OpenXR 拡張例</dt>
          <dd className="break-all">{headset.openXrExtensions.join('、') || 'このプロファイルには記載なし'}</dd>
        </div>
      </dl>
      <p className="text-muted-foreground mt-3">アプリ用メモリと描画件数は設計開始時の推定目安です。対応拡張は対象ランタイムで列挙して確認してください。</p>
      {(headset.isEstimated || headset.fovEstimated || headset.resolutionEstimated) &&
        <p className="row text-warning mt-2"><TriangleAlert aria-hidden />{headset.isEstimated ? 'プロファイル全体が推定' :
          `${[headset.fovEstimated && 'FOV', headset.resolutionEstimated && '片眼寸法'].filter(Boolean).join('・')} は推定`}</p>}
      {headset.sourceUrl && <a className="link mt-2 inline-flex" target="_blank" rel="noreferrer" href={headset.sourceUrl}>メーカー仕様</a>}
    </details>
  )
}
