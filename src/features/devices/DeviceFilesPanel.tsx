import { useCallback, useRef, useState } from 'react'
import { ArrowUp, Download, File, Folder, RefreshCw, Upload } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { EmptyState } from '@/components/ui/EmptyState'
import { InlineError } from '@/components/ui/InlineError'
import { fail, toast } from '@/components/ui/common'
import { formatBytes } from '@/core/display'
import { adbListDeviceFiles, adbPullDeviceFile, adbPushDeviceFile } from '@/lib/tauriBridge'
import { useResource } from './useResource'

const root = '/sdcard'
const shortcuts = [root, '/sdcard/Movies', '/sdcard/Pictures', '/sdcard/Download', '/sdcard/Android/data']

export function DeviceFilesPanel({ serial }: { serial?: string }) {
  return (
    <section className="panel pad stack [overflow-wrap:anywhere]" aria-label="実機ファイル管理">
      <h2>ファイル管理</h2>
      {serial ? <Explorer key={serial} serial={serial} /> :
        <>
          <p>端末で USB デバッグを許可すると、<code>/sdcard</code> 内のファイルを PC と送受信できます。</p>
          <p className="text-muted-foreground">保存先の例　動画は <code>Movies</code>、画像は <code>Pictures</code> を開きます。</p>
        </>}
    </section>
  )
}

function Explorer({ serial }: { serial: string }) {
  const [dir, setDir] = useState(root)
  const [draft, setDraft] = useState(root)
  const [transfer, setTransfer] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const load = useCallback(() => adbListDeviceFiles(serial, dir), [serial, dir])
  const { data, error, loading, refresh } = useResource(load)
  const busy = loading || !!transfer
  const edited = draft !== dir

  function open(path: string) {
    const next = path.replace(/\/+$/, '') || root
    setDraft(next)
    if (next === dir) refresh()
    else setDir(next)
    input.current?.focus()
  }

  async function sendOrSave(path?: string) {
    setTransfer(path ? 'PC に保存中' : '端末に送信中')
    try {
      const result = path ? await adbPullDeviceFile(serial, path) : await adbPushDeviceFile(serial, dir)
      if (result === null) return
      toast((path ? 'PC に保存しました。' : '端末に送信しました。') + result)
      if (!path) refresh()
    } catch (e) {
      fail(e)
    } finally {
      setTransfer('')
    }
  }

  return <>
    <div className="row flex-wrap" role="group" aria-label="クイックジャンプ">
      {shortcuts.map(path => <button key={path} disabled={busy} aria-current={dir === path ? 'location' : undefined}
        className={dir === path ? 'text-accent' : undefined} onClick={() => open(path)}>{path === root ? root : path.slice(root.length + 1)}</button>)}
    </div>
    <form className="row flex-wrap" onSubmit={e => { e.preventDefault(); if (!busy) open(draft) }}>
      <button type="button" disabled={busy || dir === root || !dir.startsWith(root + '/')} onClick={() => open(dir.slice(0, dir.lastIndexOf('/')) || root)}>
        <ArrowUp aria-hidden />上の階層
      </button>
      <label className="min-w-0 grow">パス
        <input className="num min-w-0 grow" ref={input} value={draft} readOnly={busy} required spellCheck={false}
          onChange={e => setDraft(e.target.value)} />
      </label>
      <button disabled={busy}><RefreshCw aria-hidden />{edited ? '移動' : '再読込'}</button>
    </form>
    <div className="spread flex-wrap">
      <span role="status">
        <StatusIndicator tone={busy ? 'off' : error ? 'error' : 'ok'}>
          {transfer || (loading ? '読込中' : error ? '読込失敗' : data?.length === 500 ? '先頭 500 件を表示' : data?.length + ' 件')}
        </StatusIndicator>
      </span>
      <button disabled={busy || edited || !data} onClick={() => sendOrSave()}>
        <Upload aria-hidden />PC からファイルを送信 (Push)
      </button>
    </div>
    <p className="text-muted-foreground">{error ? 'パスを確認して再読込してください。' : <>送信先は <bdi>{dir}</bdi> です。</>}512 MiB 以下のファイルを送信できます。同名ファイルは上書きできません。</p>
    {error && <InlineError message={error} retry={refresh} />}
    {!loading && data?.length === 0 && <EmptyState message="表示できるファイルやフォルダーはありません。" label="再読込" action={refresh} />}
    {!loading && !!data?.length && <ul className="divide-y divide-border" aria-label="フォルダーとファイル">
      {data.map(entry => <li key={entry.path} className="spread flex-wrap py-2">
        {entry.isDir ? <button className="min-w-0 max-w-full whitespace-pre-wrap text-left text-accent"
          disabled={busy} onClick={() => open(entry.path)}><Folder aria-hidden />{entry.name}</button> :
          <span className="row min-w-0"><File aria-hidden /><bdi className="whitespace-pre-wrap">{entry.name}</bdi></span>}
        <div className="row flex-wrap">
          {entry.sizeBytes != null && <span className="num">{formatBytes(entry.sizeBytes)}</span>}
          <span className="num text-muted-foreground">{entry.modified}</span>
          {!entry.isDir && <button disabled={busy || edited} aria-label={'PC に保存 (Pull) ' + entry.name}
            onClick={() => sendOrSave(entry.path)}><Download aria-hidden />PC に保存 (Pull)</button>}
        </div>
      </li>)}
    </ul>}
  </>
}
