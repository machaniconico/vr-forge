import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { getPlatformCapabilities, inspectOpenXrDiagnostics } from '@/lib/tauriBridge'
import { useResource } from './useResource'

export function OpenXrDiagnostics() {
  const desktop = getPlatformCapabilities().openXrRuntime
  const { data, loading, error, refresh } = useResource(inspectOpenXrDiagnostics)
  const active = data?.active
  const unavailable = !desktop && <span className="measure-tag text-muted-foreground">デスクトップ版専用 / 未取得</span>
  return (
    <div className="stack [overflow-wrap:anywhere]">
      <section className="panel pad stack" aria-label="OpenXR 診断">
        <div className="spread flex-wrap">
          <h2>アクティブランタイム</h2>
          <button disabled={!desktop || loading} title={desktop ? undefined : '診断はデスクトップ版専用です'} onClick={refresh}>再診断</button>
        </div>
        {error ? <InlineError message={error} retry={refresh} /> :
          <div role="status">
            <StatusIndicator tone={active?.name ? 'ok' : desktop && !loading ? 'warn' : 'off'}>
              {!desktop ? 'デスクトップ版で診断できます' : loading ? '診断中' : active?.name ?? '未検出'}
            </StatusIndicator>
            {active?.source && <p className="num mt-2">{active.source} / {active.manifestPath}</p>}
          </div>}
        {!!data?.advice.length && <ul className="list-disc pl-5 space-y-1">{data.advice.map(note => <li key={note}>{note}</li>)}</ul>}
      </section>
      <section className="panel pad stack">
        <div className="spread flex-wrap"><h2>ランタイム候補</h2>{unavailable}</div>
        {data?.candidates.map(item => <div key={item.manifestPath}>
          <strong>{item.name}</strong>
          <p className="num text-muted-foreground">{item.manifestPath}</p>
        </div>)}
        {desktop && data && !data.candidates.length && <p>ランタイムの定義が見つかりません。</p>}
        {!desktop && <p>SteamVR、Meta Quest Link、VDXR、Monado などの設定ファイルを確認します。</p>}
      </section>
      <section className="panel pad stack">
        <div className="spread flex-wrap"><h2>OpenXR API Layer</h2>{unavailable}</div>
        <p className="text-muted-foreground">登録されたマニフェストを表示します。アプリで実際に読み込まれるレイヤーは設定によって異なります。</p>
        {data?.layers.map(layer => <div key={layer.manifestPath} className="border-t pt-3">
          <div className="spread flex-wrap">
            <strong>{layer.name}</strong>
            <span>{layer.kind}{layer.disabled && '（無効）'}</span>
          </div>
          <p className="num text-muted-foreground">{layer.manifestPath}</p>
        </div>)}
        {desktop && data && !data.layers.length && <p>API Layer は見つかりません。</p>}
      </section>
    </div>
  )
}
