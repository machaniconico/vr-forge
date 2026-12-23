import { useState } from 'react'
import { Download, FolderOutput } from 'lucide-react'
import { headset, toast } from '@/components/ui/common'
import { InlineError } from '@/components/ui/InlineError'
import { useAppStore } from '@/store/useAppStore'
import { buildProjectScaffold, scaffoldLabels, type ScaffoldId } from '@/core/scaffolds'
import { errorMessage } from '@/core/display'
import { exportProjectZip, getPlatformCapabilities, pickProjectDirectory, writeProjectFiles } from '@/lib/tauriBridge'
import { CodeHighlight } from './CodeHighlight'

const languages: Record<string, string> = { gd: 'python', py: 'python', godot: 'ini', tscn: 'ini', cs: 'csharp' }

export function ScaffoldBuilder() {
  useAppStore(s => s.selectedHeadsetId)
  useAppStore(s => s.customHeadset)
  const h = headset()
  const [id, select] = useState<ScaffoldId>('unity-openxr')
  const [projectName, rename] = useState('ForgeXR')
  const [target, setTarget] = useState<'quest' | 'pcvr'>()
  const [rate, setRate] = useState<number>()
  const refreshRate = rate && h.refreshRates.includes(rate) ? rate : undefined
  const [path, preview] = useState('README.md')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { name, displayProfile, files } = buildProjectScaffold({ id, projectName, headset: h, target, refreshRate })
  const file = files.find(f => f.relativePath === path) ?? files[0]
  const ext = file.relativePath.split('.').pop()!
  const desktop = getPlatformCapabilities().directProjectExport

  async function save(local: boolean) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const bundle = files.map(f => ({ ...f, relativePath: name + '/' + f.relativePath }))
      if (local) {
        const folder = await pickProjectDirectory(true)
        if (!folder) return
        const count = await writeProjectFiles(folder, bundle)
        toast(name + ' に ' + count + ' ファイルを書き出しました')
      } else if (await exportProjectZip(name, bundle)) {
        toast(name + '.zip を出力しました')
      }
    } catch (e) {
      setError(errorMessage(e, '書き出しに失敗しました'))
    } finally { setBusy(false) }
  }

  return <div className="split studio-code">
    <aside className="panel scroll p-3">
      <div className="stack">
        <label className="field">テンプレート
          <select value={id} disabled={busy} onChange={e => {
            select(e.target.value as ScaffoldId)
            preview('README.md')
            setError('')
          }}>
            {Object.entries(scaffoldLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="field">プロジェクト名
          <input value={projectName} disabled={busy} maxLength={96} onChange={e => rename(e.target.value)} aria-describedby="folder-name" />
        </label>
        <p id="folder-name" className="break-all text-muted-foreground">出力先 <span className="num">{name}/</span></p>
        <div className="row">
          <label className="field flex-1">設定対象
            <select disabled={busy} value={target ?? ''} onChange={e => setTarget(e.target.value === 'quest' ? 'quest' : e.target.value ? 'pcvr' : undefined)}>
              <option value="">自動</option><option value="quest">Quest</option><option value="pcvr">PCVR</option>
            </select>
          </label>
          <label className="field flex-1">周波数 (Hz)
            <select disabled={busy || !h.refreshRates.length} value={refreshRate ?? ''} onChange={e => setRate(Number(e.target.value) || undefined)}>
              <option value="">自動</option>
              {h.refreshRates.map(hz => <option key={hz}>{hz}</option>)}
            </select>
          </label>
        </div>
        <div className="border-t pt-3"><h3>生成ファイル ({files.length})</h3>
          {files.map(({ relativePath }) => {
            const start = relativePath.lastIndexOf('/') + 1
            return <button key={relativePath} className="list num min-h-11" title={relativePath}
              aria-current={file.relativePath === relativePath} onClick={() => preview(relativePath)}>
              <span className="min-w-0">
                {start > 0 && <small className="block truncate text-muted-foreground">{relativePath.slice(0, start)}</small>}
                <span className="block truncate wrap-normal">{relativePath.slice(start)}</span>
              </span>
            </button>
          })}
        </div>
      </div>
    </aside>
    <section className="panel column gap-3 p-4 overflow-auto">
      <div><h3 className="break-words">{h.name}</h3><p className="num text-muted-foreground">{displayProfile}</p></div>
      <h3 className="num break-all">{file.relativePath}</h3>
      <CodeHighlight key={path} code={file.content} language={languages[ext] ?? ext} label={file.relativePath} />
      {error && <InlineError message={error} label="閉じる" retry={() => setError('')} />}
      <div className="actions">
        {busy && <span role="status">書き出し中</span>}
        {desktop && <button disabled={busy} onClick={() => void save(true)}><FolderOutput />フォルダに書き出す</button>}
        <button className="primary" disabled={busy} onClick={() => void save(false)}><Download />ZIP ダウンロード</button>
      </div>
    </section>
  </div>
}
