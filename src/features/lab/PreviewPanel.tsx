import { useEffect, useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { fail, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import {
  adbListDevices, adbSetupReverse, getPlatformCapabilities, previewServerStart, previewServerStatus,
  previewServerStop, type AdbDevice, type PreviewServerInfo,
} from '@/lib/tauriBridge'
import { colors } from './sceneColors'

async function start(file: File | undefined, lan: boolean) {
  const { default: script } = await import('virtual:preview-client')
  const html = `<!doctype html><html lang="ja"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>VR Forge | WebXR</title>
<style>body{margin:0;background:${colors.space};color:${colors.white};font:16px sans-serif}
p{position:absolute;left:1rem;pointer-events:none}canvas{display:block}</style>
<body data-model="${!!file}"><p role="status">プレビューを読み込み中</p>
<script>${script.replace(/<\/script/gi, '<\\/script')}</script></body></html>`
  return previewServerStart(html, file, 0, lan)
}

// Serialize ownership across rapid model changes, including an outstanding FileReader.
let queue = Promise.resolve()
function enqueue(job: () => Promise<void>) {
  queue = queue.then(job).catch(fail)
}

export function PreviewPanel({ file, loading }: { file?: File; loading: boolean }) {
  const desktop = getPlatformCapabilities().platform === 'desktop'
  const [info, setInfo] = useState<PreviewServerInfo>()
  const [lan, setLan] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [devices, setDevices] = useState<AdbDevice[]>([])
  const [checking, setChecking] = useState(false)
  const [adbError, setAdbError] = useState('')
  const tooLarge = file && file.size > 50_000_000
  function run(action: () => Promise<PreviewServerInfo>) {
    setBusy(true)
    setError('')
    enqueue(async () => {
      try { setInfo(await action()) }
      catch (cause) { setError(errorMessage(cause, '配信状態を確認できません。')) }
      finally { setBusy(false) }
    })
  }
  useEffect(() => {
    if (!desktop) return
    run(previewServerStatus)
    return () => enqueue(previewServerStop)
  }, [desktop, file])
  async function refresh() {
    setChecking(true)
    setAdbError('')
    try { setDevices((await adbListDevices()).filter(d => d.state === 'device')) }
    catch (cause) { setDevices([]); setAdbError(errorMessage(cause, '端末を取得できません。')) }
    finally { setChecking(false) }
  }
  useEffect(() => {
    if (info?.running) void refresh()
  }, [info?.port])
  return <section className="lab-diagnostics stack">
    <h3>HMD 実機プレビュー配信</h3>
    {!desktop ? <p>デスクトップ版から、USB 接続の HMD に WebXR を<span className="whitespace-nowrap">配信できます。</span></p> : <>
      <StatusIndicator tone={info?.running ? 'ok' : 'off'}>{busy ? '処理中' : info?.running ? '配信中' : '停止中'}</StatusIndicator>
      {info?.running ? <>
        <p className="wrap-anywhere">{info.hasModel ? 'モデル' : 'デフォルトシーン'}を配信中。モデル変更または監査画面を離れると停止します。</p>
        <code>{info.localUrl}</code>
        {info.allowLan && <p className="text-warning wrap-anywhere">{info.lanUrl ?? 'LAN 配信中（IP を取得できません）'}</p>}
        <button disabled={busy} onClick={() => run(async () => { await previewServerStop(); return previewServerStatus() })}>配信を停止</button>
        <p>USB デバッグを許可し、ポート転送後に HMD のブラウザで localhost を開いてください。</p>
        {devices.map(device => <button key={device.serial} disabled={busy || checking} className="wrap-anywhere !whitespace-normal"
          onClick={async () => {
            setChecking(true)
            try { await adbSetupReverse(device.serial, info.port); toast('ADB ポート転送を設定しました') }
            catch (cause) { fail(cause) }
            finally { setChecking(false) }
          }}>ADB ポート転送 / {device.model ? device.model + ' (' + device.serial + ')' : device.serial}</button>)}
        {adbError ? <p role="alert">{adbError}</p> : !checking && !devices.length && <p>接続済みの ADB 端末がありません。</p>}
        <button disabled={checking} onClick={refresh}>{checking ? 'ADB 処理中' : 'ADB 端末を再検出'}</button>
      </> : <>
        <p className="wrap-anywhere">{file?.name ?? 'デフォルトシーン（トーラスノット）'}</p>
        <label><input type="checkbox" checked={lan} disabled={busy} onChange={e => setLan(e.target.checked)} />LAN 配信を許可</label>
        {lan && <p className="text-warning">全ネットワークで認証なしで公開します。モデルも取得できます。LAN の HTTP 表示では VR モードを利用できません。</p>}
        {tooLarge && <p className="text-warning">配信できるモデルは 50 MB 以下です。</p>}
        <button disabled={busy || loading || tooLarge} onClick={() => run(() => start(file, lan))}>配信を開始</button>
      </>}
      {error && <InlineError message={error} retry={() => run(previewServerStatus)} label="状態を再確認" />}
    </>}
  </section>
}
