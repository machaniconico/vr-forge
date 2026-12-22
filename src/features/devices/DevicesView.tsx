import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { app, Tabs } from '@/components/ui/common'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { EmptyState } from '@/components/ui/EmptyState'
import { adbListDevices, detectAdb, getPlatformCapabilities } from '@/lib/tauriBridge'
import { DeviceActions } from './DeviceActions'
import { LogcatViewer } from './LogcatViewer'
import { OpenXrDiagnostics } from './OpenXrDiagnostics'
import { deviceState, metrics } from './devicesUtils'
import { useResource } from './useResource'

async function discover() {
  const adb = await detectAdb()
  const devices = adb.available ? await adbListDevices() : []
  return { adb, devices }
}

export default function DevicesView() {
  const link = useAppStore(s => s.deepLinkPayload)
  const panel = link?.targetTab === 'devices' ? link.presetParams.panel : undefined
  const [tab, setTab] = useState(panel === 'logcat' ? 1 : panel === 'openxr' ? 2 : 0)
  useEffect(() => {
    if (link?.targetTab === 'devices') app().clearDeepLink()
  }, [link])

  const [selected, setSelected] = useState('')
  const desktop = getPlatformCapabilities().adbDeviceHub
  const { data, loading, refresh, error } = useResource(discover)
  const devices = data?.devices ?? []
  const device = devices.find(d => d.serial === selected) ?? devices.find(d => d.state === 'device') ?? devices[0]
  const connected = device?.state === 'device'
  const deviceName = [device?.manufacturer, device?.model].filter(Boolean).join(' ')
  return (
    <Tabs names={['実機と APK', 'Logcat', 'OpenXR 診断']} index={tab} change={setTab}>
      <div className="scroll [overflow-wrap:anywhere]">
        {tab === 2 ? <OpenXrDiagnostics /> :
          <div className="stack">
            <section className="panel pad stack" aria-label="実機接続">
              <div className="spread flex-wrap">
                <h2>Meta Quest / Android XR</h2>
                {desktop && <button disabled={loading} onClick={refresh}>
                  <RefreshCw aria-hidden />{loading ? '検出中' : data?.adb.available ? '端末を更新' : 'ADB を再検出'}
                </button>}
              </div>
              {!desktop ? <>
                <StatusIndicator tone="off">Web プレビュー</StatusIndicator>
                <p>実機操作はデスクトップ版で利用できます。SDK Platform-Tools をインストールし、開発者モードを有効にした端末を接続してください。</p>
              </> : error ? <InlineError message={error} retry={refresh} /> :
                data && !data.adb.available ? <>
                  <StatusIndicator tone="warn">ADB を実行できません</StatusIndicator>
                  <p>Android Studio の SDK Manager で Android SDK Platform-Tools をインストールしてください。</p>
                  <p>SDK の場所を ANDROID_SDK_ROOT または ANDROID_HOME に設定するか、platform-tools を PATH に追加し、VR Forge を再起動してください。</p>
                </> : device ? <>
                  <div className="spread flex-wrap">
                    <label className="min-w-0">操作端末
                      <select className="min-w-0" value={device.serial} onChange={e => setSelected(e.target.value)}>
                        {devices.map(d => <option value={d.serial} key={d.serial}>{[d.model, d.serial].filter(Boolean).join(' / ')} ({d.connection})</option>)}
                      </select>
                    </label>
                    <StatusIndicator tone={connected ? 'ok' : 'warn'}>{deviceState(device.state)}</StatusIndicator>
                  </div>
                  {connected && <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    {metrics(device).map(([label, value]) => <div key={label}>
                      <dt className="text-muted-foreground">{label}</dt><dd className="num">{value}</dd>
                    </div>)}
                  </dl>}
                  <p className="num text-muted-foreground">{[deviceName, device.serial, device.connection].filter(Boolean).join(' / ')}</p>
                </> : !loading && <EmptyState message="端末が見つかりません。USB デバッグを有効にし、端末でこの PC を許可してください。" label="再確認" action={refresh} />}
              {data?.adb.available && <details>
                <summary>ADB のバージョンと場所</summary>
                <p className="num whitespace-pre-wrap">{data.adb.version}</p><p className="num">{data.adb.path}</p>
              </details>}
            </section>
            {tab === 1 ? <LogcatViewer key={connected ? device.serial : undefined} serial={connected ? device.serial : undefined} /> :
              connected ? <DeviceActions key={device.serial} device={device} /> :
              <section className="panel pad stack">
                <h2>APK 管理と実機撮影</h2>
                <p>接続後にアプリのインストール・起動・削除、スクリーンショットの Portfolio 添付、最長 60 秒の録画ができます。</p>
              </section>}
          </div>}
      </div>
    </Tabs>
  )
}
