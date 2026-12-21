import { useCallback, useState } from 'react'
import { Camera, Video } from 'lucide-react'
import { app, fail, toast } from '@/components/ui/common'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { InlineError } from '@/components/ui/InlineError'
import type { Snapshot } from '@/core/portfolioBuilder'
import { createExternalScreenshot } from '@/core/snapshots'
import { adbCaptureScreenshot, adbInstallApk, adbLaunchPackage, adbListPackages, adbPickApkFile,
  adbRecordScreen, adbUninstallPackage, exportPngFile, type AdbDevice } from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'
import { filterText } from './devicesUtils'
import { useResource } from './useResource'

export function DeviceActions({ device }: { device: AdbDevice }) {
  const { serial, model } = device
  const [busy, setBusy] = useState('')
  const [remove, setRemove] = useState('')
  const [seconds, setSeconds] = useState(15)
  const [query, setQuery] = useState('')
  const [shot, setShot] = useState<Snapshot>()
  const [target, setTarget] = useState('')
  const artifacts = useAppStore(s => s.artifacts)
  const packages = useResource(useCallback(() => adbListPackages(serial), [serial]))
  const matches = filterText(packages.data ?? [], query)
  async function perform(label: string, action: () => Promise<void>) {
    setBusy(label)
    try { await action() } catch (e) { fail(e) } finally { setBusy('') }
  }
  async function capture() {
    const pngBase64 = await adbCaptureScreenshot(serial)
    const image = new Image()
    image.src = pngBase64
    await image.decode()
    const headsetId = model ?? 'Android XR'
    setShot(createExternalScreenshot({
      headsetId, width: image.naturalWidth, height: image.naturalHeight,
      alt: headsetId + ' の実機画面', pngBase64,
    }))
  }
  function attach(snapshot: Snapshot) {
    const item = app().artifacts.find(a => a.id === target && !a.isSample)
    if (target && !item) return fail('添付先の作品を選び直してください')
    app().saveSnapshot(snapshot)
    if (item && !item.snapshotIds.includes(snapshot.id)) {
      app().saveArtifact({ ...item, snapshotIds: [...item.snapshotIds, snapshot.id] })
    }
    toast('Portfolio に実機画像を追加しました', item?.id ?? true)
  }
  return (
    <>
      {busy && <p role="status">{busy}</p>}
      <section className="panel pad stack">
        <div className="spread flex-wrap">
          <h2>実機撮影</h2>
          <div className="actions">
            <button disabled={!!busy} onClick={() => perform('撮影中', capture)}><Camera aria-hidden />スクリーンショット</button>
            <label>録画時間
              <select className="num" value={seconds} disabled={!!busy} onChange={e => setSeconds(Number(e.target.value))}>
                {[5, 15, 30, 60].map(n => <option key={n} value={n}>{n} 秒</option>)}
              </select>
            </label>
            <button disabled={!!busy} onClick={() => perform('録画と転送が完了するまでお待ちください', async () => {
              if (await adbRecordScreen(serial, seconds)) toast('録画を MP4 で保存しました')
            })}><Video aria-hidden />録画</button>
          </div>
        </div>
        {shot && <>
          <img className="max-h-80 object-contain" src={shot.pngBase64} alt={shot.alt} />
          <div className="row flex-wrap">
            <button disabled={!!busy} onClick={() => perform('保存中', async () => {
              if (await exportPngFile('device.png', shot.pngBase64)) toast('PNG を保存しました')
            })}>PNG 保存</button>
            <label className="min-w-0">添付先
              <select className="min-w-0" value={target} onChange={e => setTarget(e.target.value)}>
                <option value="">証拠一覧のみ</option>
                {artifacts.filter(a => !a.isSample).map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
              </select>
            </label>
            <button onClick={() => attach(shot)}>Portfolio に追加</button>
          </div>
        </>}
      </section>
      <section className="panel pad stack" aria-label="APK 管理">
        <div className="spread flex-wrap">
          <h2>ユーザー導入アプリ</h2>
          <button className="primary" disabled={!!busy} onClick={() => perform('APK を選択してインストール中', async () => {
            const path = await adbPickApkFile()
            if (!path) return
            await adbInstallApk(serial, path)
            setQuery('')
            packages.refresh()
            toast('APK をインストールしました')
          })}>APK を選んでインストール</button>
        </div>
        <div className="row flex-wrap">
          <label>パッケージ検索<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
          <button disabled={packages.loading || !!busy} onClick={packages.refresh}>一覧を更新</button>
        </div>
        {packages.loading ? <p role="status">アプリを取得中</p> : packages.error ?
          <InlineError message={packages.error} retry={packages.refresh} /> :
          !matches.length ? <p>{query ? '一致するパッケージはありません。' : 'ユーザー導入アプリはありません。'}</p> :
          <ul>{matches.map(name => <li key={name} className="spread flex-wrap border-t py-2">
            <span className="num [overflow-wrap:anywhere]">{name}</span>
            <div className="actions">
              <button disabled={!!busy} aria-label={name + ' を起動'} onClick={() => perform('起動中', async () => {
                await adbLaunchPackage(serial, name)
                toast(name + ' を起動しました')
              })}>起動</button>
              <button disabled={!!busy} aria-label={name + ' をアンインストール'} onClick={() => setRemove(name)}>アンインストール</button>
            </div>
          </li>)}</ul>}
        {remove && <ConfirmDialog title="アプリをアンインストールしますか？"
          description={serial + ' から ' + remove + ' とアプリデータを削除します。元に戻せません。'}
          actionLabel="アンインストール" close={() => setRemove('')} confirm={() => {
            setRemove('')
            void perform('アンインストール中', async () => {
              await adbUninstallPackage(serial, remove)
              packages.refresh()
              toast(remove + ' をアンインストールしました')
            })
          }} />}
      </section>
    </>
  )
}
