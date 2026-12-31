import { Activity, useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { app, focusWorkspaceTarget, Tabs } from '@/components/ui/common'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { EmptyState } from '@/components/ui/EmptyState'
import { adbListDevices, detectAdb, getPlatformCapabilities } from '@/lib/tauriBridge'
import { CrashAnalyzerPanel } from './CrashAnalyzerPanel'
import { DeviceFilesPanel } from './DeviceFilesPanel'
import { DevicePerfPanel } from './DevicePerfPanel'
import { DeviceActions } from './DeviceActions'
import { LogcatViewer } from './LogcatViewer'
import { OpenXrDiagnostics } from './OpenXrDiagnostics'
import { deviceState, metrics } from './devicesUtils'
import { useResource } from './useResource'

const panelNames = {
  devices: '実機と APK',
  perf: '性能とチューニング',
  files: 'ファイル管理',
  logcat: 'Logcat',
  openxr: 'OpenXR 診断',
  crash: 'クラッシュ解析',
}
const panels = Object.keys(panelNames)

async function discover() {
  const adb = await detectAdb()
  const devices = adb.available ? await adbListDevices() : []
  return { adb, devices }
}

export default function DevicesView() {
  const link = useAppStore(s => s.deepLinkPayload)
  const panel = link?.targetTab === 'devices' ? link.presetParams.panel : undefined
  const target = panels.find(id => id === panel) ?? 'devices'
  const [tab, setTab] = useState(target)
  const [logSerial, setLogSerial] = useState('')
  const [crashLog, setCrashLog] = useState('')
  const [crashDeviceName, setCrashDeviceName] = useState('')
  function change(id: string) {
    setLogSerial('')
    setTab(id)
  }
  useEffect(() => {
    if (link?.targetTab === 'devices') {
      change(target)
      app().clearDeepLink()
    }
  }, [link, target])

  const [selected, setSelected] = useState('')
  const desktop = getPlatformCapabilities().adbDeviceHub
  const { data, loading, refresh, error } = useResource(discover)
  const devices = data?.devices ?? []
  const device = devices.find(d => d.serial === selected) ?? devices.find(d => d.state === 'device') ?? devices[0]
  const [perfDevice, setPerfDevice] = useState(device?.serial)
  if (device && device.serial !== perfDevice) setPerfDevice(device.serial)
  const connected = device?.state === 'device'
  const autoStartLogs = connected && logSerial === device.serial
  const diagnostics = tab === 'openxr' || tab === 'crash'
  const deviceName = [device?.manufacturer, device?.model].filter(Boolean).join(' ')
  return (
    <Tabs names={Object.values(panelNames)} index={panels.indexOf(tab)} change={index => change(panels[index])}>
      <Activity mode={tab === 'crash' ? 'visible' : 'hidden'}>
        <CrashAnalyzerPanel rawLog={crashLog} deviceName={crashDeviceName}
          deviceSerial={desktop && connected ? device.serial : undefined}
          onLogChange={(text, newSource) => {
            setCrashLog(text)
            if (newSource) setCrashDeviceName(newSource === 'device' ? deviceName : '')
          }} />
      </Activity>
      <div hidden={tab === 'crash'} className={'scroll [overflow-wrap:anywhere]' + (desktop ? '' : ' w-full max-w-[920px] mx-auto')}>
        {tab === 'openxr' && <OpenXrDiagnostics />}
        <Activity mode={diagnostics ? 'hidden' : 'visible'}>
          <div className="stack">
            <section className="panel pad stack" aria-label="実機接続">
              <div className="spread flex-wrap">
                <h2>Meta Quest / Android XR</h2>
                {desktop && <button disabled={loading} onClick={refresh}>
                  <RefreshCw aria-hidden />{loading ? '検出中' : data?.adb.available ? '端末を更新' : 'ADB を再検出'}
                </button>}
              </div>
              {!desktop ? <>
                <p className="text-muted-foreground"><span className="measure-tag mr-2">Web プレビュー</span>実機操作はデスクトップ版で利用できます。</p>
                <details key={tab} open={tab === 'devices'} className="border-t">
                  <summary>接続前の確認</summary>
                  <ol className="list-decimal pl-5 mt-2 space-y-2">
                    <li>PC に Android SDK Platform-Tools をインストールします。</li>
                    <li>ヘッドセットの開発者モードを有効にします。</li>
                    <li>データ通信対応の USB ケーブルで接続し、端末で USB デバッグを許可します。</li>
                  </ol>
                  <p className="mt-3 text-muted-foreground"><code>adb devices</code> で端末の状態が <code>device</code> になれば接続完了です。</p>
                </details>
              </> : error ? <InlineError message={error} retry={refresh} /> :
                data && !data.adb.available ? <>
                  <StatusIndicator tone="warn">ADB を実行できません</StatusIndicator>
                  <p>Android Studio の SDK Manager で Android SDK Platform-Tools をインストールしてください。</p>
                  <p>SDK の場所を ANDROID_SDK_ROOT または ANDROID_HOME に設定するか、platform-tools を PATH に追加し、VR Forge を再起動してください。</p>
                </> : device ? <>
                  <div className="spread flex-wrap">
                    <label className="min-w-0">操作端末
                      <select className="min-w-0" value={device.serial} onChange={e => { setSelected(e.target.value); setLogSerial('') }}>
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
            <Activity mode={tab === 'files' ? 'visible' : 'hidden'}>
              <DeviceFilesPanel serial={connected ? device.serial : undefined} />
            </Activity>
            {tab === 'logcat' && <LogcatViewer key={connected ? device.serial + '/' + autoStartLogs : undefined}
              serial={connected ? device.serial : undefined} autoStart={autoStartLogs}
              onAnalyze={text => {
                setCrashLog(text)
                setCrashDeviceName(deviceName)
                setTab('crash')
                focusWorkspaceTarget()
              }} />}
            <Activity mode={tab === 'perf' ? 'visible' : 'hidden'}>
              <DevicePerfPanel key={perfDevice} serial={connected ? device.serial : undefined} />
            </Activity>
            {connected ? <Activity mode={tab === 'devices' ? 'visible' : 'hidden'}>
              <DeviceActions key={device.serial} device={device}
                reconnect={serial => { setSelected(serial); refresh() }}
                startLogs={() => { setLogSerial(device.serial); setTab('logcat') }} />
            </Activity> : tab === 'devices' &&
              <section className="panel pad stack">
                <h2>APK 管理と実機撮影</h2>
                <p>接続後にアプリのインストール・起動・削除、スクリーンショットの Portfolio 添付、最長 60 秒の録画ができます。</p>
              </section>}
          </div>
        </Activity>
      </div>
    </Tabs>
  )
}
