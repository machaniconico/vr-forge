import { useEffect, useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { fail, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import { scrcpyPresets } from '@/core/devicePerf'
import { adbDeployAndLaunch, adbDisconnectWireless, adbEnableWireless, adbInspectApk, adbPickApkFile,
  inspectApkArchive, type ApkInspectionReport, detectScrcpy, launchScrcpy, stopScrcpy, type AdbDevice, type ApkFileInfo, type ScrcpyPreset } from '@/lib/tauriBridge'
import { useResource } from './useResource'

export interface DeployProps {
  device: AdbDevice
  reconnect: (serial: string) => void
  startLogs: () => void
}

export function DeviceDeployPanel({ device, reconnect, startLogs, installed }: DeployProps & { installed: () => void }) {
  const { serial } = device
  const [path, setPath] = useState('')
  const [info, setInfo] = useState<ApkFileInfo>()
  const [archive, setArchive] = useState<ApkInspectionReport>()
  const [changed, setChanged] = useState(false)
  const [watch, setWatch] = useState(false)
  const [watchError, setWatchError] = useState('')
  const [name, setName] = useState('')
  const [logs, setLogs] = useState(false)
  const [port, setPort] = useState('5555')
  const [preset, setPreset] = useState<ScrcpyPreset>({ mode: 'full', maxFps: 60, bitRateMbps: 8 })
  const [busy, setBusy] = useState('')
  const scrcpy = useResource(detectScrcpy)
  const emptyApk = info?.exists && info.sizeBytes === 0
  const invalidName = !!name.trim() && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)*$/.test(name.trim())
  const invalidPort = !/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535

  useEffect(() => {
    if (!watch || !path || busy) return
    let current = true
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      try {
        const next = await adbInspectApk(path)
        if (!current) return
        if (next.modifiedMs !== info?.modifiedMs || next.sizeBytes !== info?.sizeBytes || next.exists !== info?.exists) {
          setArchive(undefined)
          setInfo(next)
          setChanged(true)
        } else timer = setTimeout(check, 2500)
      } catch (e) {
        if (current) { setWatchError(errorMessage(e)); setWatch(false) }
      }
    }
    void check()
    return () => { current = false; clearTimeout(timer) }
  }, [path, watch, info, busy])

  async function perform(label: string, action: () => Promise<void>) {
    setBusy(label)
    try { await action() } catch (e) { fail(e) } finally { setBusy('') }
  }

  return <>
    <section className="panel pad stack" aria-label="APK デプロイ">
      <div className="spread flex-wrap">
        <h2>APK デプロイ</h2>
        <button disabled={!!busy} onClick={() => perform('APK を確認中', async () => {
          const file = await adbPickApkFile()
          if (!file) return
          const metadata = await adbInspectApk(file)
          if (file !== path) setName('')
          setArchive(undefined)
          setInfo(metadata)
          setPath(file)
          setChanged(false)
          setWatchError('')
        })}>APK を選択</button>
      </div>
      {path && info && <div className="stack">
        <p className="num">{path}</p>
        <div className="row flex-wrap" role="status">
          {!info.exists ? <StatusIndicator tone="warn">ファイルが見つかりません</StatusIndicator> : <>
            {changed && <StatusIndicator tone="ok">更新を検出</StatusIndicator>}
            <span className="num">{(info.sizeBytes / 1024 ** 2).toFixed(1)} MiB / {new Date(info.modifiedMs).toLocaleString('ja-JP')}</span>
            <button disabled={!!busy || emptyApk} onClick={() => perform('APK を解析中', async () => {
              setArchive(undefined)
              setArchive(await inspectApkArchive(path))
            })}>APK を静的解析</button>
            {emptyApk && <p id="apk-empty" className="text-destructive">APK が 0 バイトのためデプロイできません。</p>}
          </>}
        </div>
        {archive && <p role="status" className="wrap-anywhere">
          ABI {archive.abis.join(' / ') || '未検出'} ・ {archive.detectedEngines.join(' / ') || 'エンジン未検出'}
          ・ {archive.entryCount} 件 ・ {archive.hasManifest ? 'Manifest あり' : 'Manifest なし'}
        </p>}
      </div>}
      <label className="flex-wrap">起動パッケージ（任意）
        <input className="num min-w-0 grow" value={name} disabled={!!busy} maxLength={255} placeholder="com.example.app"
          aria-invalid={invalidName} aria-describedby={invalidName ? 'package-error' : undefined} onChange={e => setName(e.target.value)} />
      </label>
      {invalidName && <p id="package-error" className="text-destructive">各区切りは英字で始め、半角英数字と下線を使ってください。</p>}
      <div className="row flex-wrap">
        <label><input type="checkbox" disabled={!path || !!busy} checked={watch} onChange={e => setWatch(e.target.checked)} />APK の更新を監視</label>
        <label><input type="checkbox" disabled={!!busy} checked={logs} onChange={e => setLogs(e.target.checked)} />デプロイ後に Logcat 開始</label>
      </div>
      {watchError && <InlineError message={watchError} retry={() => { setWatchError(''); setWatch(true) }} />}
      <div className="spread flex-wrap">
        <span role="status">{busy}</span>
        <button className="primary" disabled={!!busy || !info?.exists || !info.sizeBytes || invalidName}
          aria-describedby={emptyApk ? 'apk-empty' : undefined}
          onClick={() => perform('デプロイ中', async () => {
            const snapshot = await adbInspectApk(path)
            setArchive(undefined)
            setInfo(snapshot)
            if (!snapshot.exists || snapshot.sizeBytes === 0) return
            const result = await adbDeployAndLaunch(serial, path, name.trim() || undefined)
            setChanged(false)
            toast(result.launchMessage == null ? 'APK をインストールしました' : name.trim() + ' を起動しました')
            installed()
            if (logs) startLogs()
          })}>{name.trim() ? 'デプロイして起動' : 'デプロイ'}</button>
      </div>
    </section>
    <section className="panel pad stack" aria-label="ワイヤレス ADB">
      <div className="spread flex-wrap">
        <h2>ワイヤレス ADB</h2>
        {device.connection === 'USB' ? <div className="actions">
          <label>ポート<input className="num w-24" type="number" min={1024} max={65535} value={port} disabled={!!busy}
            aria-invalid={invalidPort} aria-describedby={invalidPort ? 'port-error' : undefined} onChange={e => setPort(e.target.value)} /></label>
          <button disabled={!!busy || invalidPort} onClick={() => perform('Wi-Fi に接続中', async () => {
            const result = await adbEnableWireless(serial, Number(port))
            toast(result.endpoint + ' に接続しました')
            reconnect(result.endpoint)
          })}>Wi-Fi に切り替え</button>
        </div> : <button disabled={!!busy || !/^\d+(\.\d+){3}:\d+$/.test(serial)} onClick={() => perform('切断中', async () => {
          await adbDisconnectWireless(serial)
          toast(serial + ' を切断しました')
          reconnect('')
        })}>Wi-Fi を切断</button>}
      </div>
      {invalidPort && <p id="port-error" className="text-destructive">1024〜65535 の整数を入力してください。</p>}
      <p className="text-muted-foreground">信頼できる同一ネットワークで使用してください。切断しても端末側の TCP 待ち受けは継続します。</p>
    </section>
    <section className="panel pad stack" aria-label="ミラーリング">
      <div className="spread flex-wrap">
        <h2>scrcpy ミラーリング</h2>
        <button disabled={!!busy} onClick={() => perform('停止中', async () => {
          await stopScrcpy()
          toast('ミラーリングを停止しました')
        })}>ミラーリング停止</button>
      </div>
      {scrcpy.loading ? <p role="status">scrcpy を検出中</p> : scrcpy.error ?
        <InlineError message={scrcpy.error} retry={scrcpy.refresh} /> : !scrcpy.data?.available ?
        <InlineError message="scrcpy を PATH に追加してください。" retry={scrcpy.refresh} label="再検出" /> : <>
          <p className="num text-muted-foreground">{scrcpy.data.version}</p>
          <div className="row flex-wrap">
            <label>表示範囲<select disabled={!!busy} value={preset.mode} onChange={e => setPreset({ ...preset, mode: e.target.value as ScrcpyPreset['mode'] })}>
              {scrcpyPresets.map(p => <option key={p.mode} value={p.mode}>{p.label}</option>)}
            </select></label>
            <label>最大 FPS<select disabled={!!busy} value={preset.maxFps} onChange={e => setPreset({ ...preset, maxFps: Number(e.target.value) as ScrcpyPreset['maxFps'] })}>
              {[30, 60, 90].map(n => <option key={n}>{n}</option>)}
            </select></label>
            <label>映像ビットレート (Mbps)<select disabled={!!busy} value={preset.bitRateMbps} onChange={e => setPreset({ ...preset, bitRateMbps: Number(e.target.value) })}>
              {Array.from({ length: 17 }, (_, i) => <option key={i}>{i + 4}</option>)}
            </select></label>
            <button disabled={!!busy} onClick={() => perform('ミラーリングを開始中', async () => {
              toast(await launchScrcpy(serial, preset))
            })}>ミラーリング開始</button>
          </div>
        </>}
    </section>
  </>
}
