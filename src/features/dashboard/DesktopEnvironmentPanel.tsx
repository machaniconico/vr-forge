import { useContext } from 'react'
import { app } from '@/components/ui/common'
import { DesktopEnvironmentContext } from '@/lib/desktopEnvironment'
import { getPlatformCapabilities } from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'

export function DesktopEnvironmentPanel() {
  const { runtime, telemetry } = useContext(DesktopEnvironmentContext)
  const listening = useAppStore((s) => s.oscListening)
  if (!getPlatformCapabilities().localProjectAudit) {
    return <p className="text-muted-foreground">OpenXR 検知、OSC 待受、ローカルプロジェクト監査はデスクトップ版で利用できます。</p>
  }

  const pending = telemetry === undefined ? '計測中' : '計測不可'
  const metrics = [
    ['OpenXR', runtime?.name ?? (runtime === undefined ? '未確認' : '検知不可')],
    ['SteamVR', runtime === undefined ? '未確認' : runtime?.steamVrDetected ? '検出済み' : '検知不可'],
    ['OS', telemetry ? telemetry.os + ' / ' + telemetry.architecture : pending],
    ['CPU', telemetry?.logicalCpuCount ? telemetry.logicalCpuCount + ' 論理コア' : pending],
    ['利用可能メモリ', telemetry?.availableMemoryBytes == null ? pending : (telemetry.availableMemoryBytes / 2 ** 30).toFixed(1) + ' GiB'],
    ['GPU', telemetry?.gpuName ?? pending],
    ['OSC', listening ? '待受中' : '停止'],
  ]

  return (
    <section className="panel pad stack" aria-labelledby="desktop-environment-heading">
      <div className="spread flex-wrap">
        <h2 id="desktop-environment-heading">デスクトップ環境</h2>
        <button onClick={() => app().openDeepLink({ targetTab: 'calculators', presetParams: { panel: 'frame-budget' } })}>
          ローカルプロジェクト監査を開く
        </button>
      </div>
      <dl className="grid grid-cols-2 md:grid-cols-3 gap-3" aria-live="polite">
        {metrics.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="num break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
