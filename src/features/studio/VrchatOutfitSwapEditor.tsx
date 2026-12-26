import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { unityEntry } from '@/core/unityDirectDeploy'
import { unityPackageStem } from '@/core/unityPackage'
import { evaluateOutfitSwap, generateOutfitSwapBundle, OUTFIT_SWAP_PRESETS } from '@/core/vrchatOutfitSwap'
import { exportBinaryZip } from '@/lib/tauriBridge'
import type { OutfitEditorProps } from './VrchatAssetStudioPanel'

const section = 'grid min-w-0 gap-2 border-t border-border pt-2'
function remove(label: string, action: () => void) {
  return <button className="destructive" aria-label={label + 'を削除'} onClick={action}><Trash2 />削除</button>
}
function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => i === index ? value : item)
}

function OutfitPaths({ paths, change }: { paths: string[]; change: (paths: string[]) => void }) {
  const [draft, setDraft] = useState<string>()
  return <label className="field">相対パス（改行・カンマ区切り）
    <textarea rows={2} value={draft ?? paths.join('\n')} onBlur={() => setDraft(undefined)}
      onChange={e => {
        setDraft(e.target.value)
        change(e.target.value.split(/[,，\n]/).map(p => p.trim()).filter(Boolean))
      }} />
  </label>
}

export function VrchatOutfitSwapEditor({ input, change, tools }: OutfitEditorProps) {
  const { Split, Files, fields, preset, nextName, packageAction, textEntries } = tools
  const { outfits, materialSwaps, accessories, defaultOutfitIndex } = input
  const f = fields(input, change)
  const report = evaluateOutfitSwap(input)
  const errors = report.status === 'over' ? [...report.errors, '同期量が 256 bit を超えています。同期する項目を減らしてください。'] : report.errors
  const files = errors.length ? [] : generateOutfitSwapBundle(input)
  const entries = () => textEntries(files)
  const stem = unityPackageStem(input.avatarName)
  const used = [input.outfitParamName, ...[...materialSwaps, ...accessories].flatMap(a => [a.id, a.paramName])]
  function addOutfit() {
    const id = nextName('Outfit', outfits.map(o => o.id))
    change({ ...input, outfits: [...outfits, { id, label: id, objectPaths: ['Outfits/' + id] }] })
  }
  function deleteOutfit(index: number) {
    const remaining = outfits.filter((_, i) => i !== index)
    const selected = remaining.indexOf(outfits[defaultOutfitIndex])
    change({ ...input, outfits: remaining, defaultOutfitIndex: Math.max(0, selected) })
  }
  function addGroup() {
    const id = nextName('Color', used)
    change({ ...input, materialSwaps: [...materialSwaps, {
      id, label: id, paramName: id, rendererPath: '', materialSlot: 0,
      variants: ['A', 'B'].map(label => ({ id: label, label, materialAssetPath: '' })),
    }] })
  }
  function addAccessory() {
    const id = nextName('Accessory', used)
    change({ ...input, accessories: [...accessories, {
      id, label: id, paramName: id, objectPath: 'Accessories/' + id, defaultOn: false, synced: input.synced, saved: input.saved,
    }] })
  }

  return <Split controls={<div className="stack pb-6">
    {preset(OUTFIT_SWAP_PRESETS, input, change, p => p.avatarName)}
    {f.text('avatarName', 'アバター名')}
    {f.check('useModularAvatar', 'Modular Avatar で統合')}
    <fieldset className="row flex-wrap">
      <legend>衣装・マテリアルの設定</legend>
      {f.check('synced', '同期')}{f.check('saved', '保存')}
    </fieldset>
    <h2>衣装（{outfits.length}）</h2>
    {!!outfits.length && <>
      {f.text('outfitParamName', '衣装パラメータ名')}
      {f.select('defaultOutfitIndex', '初期衣装', outfits.map((_, i) => i), outfits.map(o => o.label))}
    </>}
    {outfits.map((o, i) => {
      const set = (value: typeof o) => change({ ...input, outfits: replace(outfits, i, value) })
      return <fieldset className={section} key={o.id}>
        <legend>衣装 {i + 1}</legend>
        {fields(o, set).text('label', 'メニュー名')}
        <OutfitPaths paths={o.objectPaths} change={objectPaths => set({ ...o, objectPaths })} />
        {remove('衣装 ' + (i + 1), () => deleteOutfit(i))}
      </fieldset>
    })}
    <button onClick={addOutfit}><Plus />衣装を追加</button>

    <h2>マテリアル（{materialSwaps.length}）</h2>
    {materialSwaps.map((g, i) => {
      const set = (value: typeof g) => change({ ...input, materialSwaps: replace(materialSwaps, i, value) })
      const row = fields(g, set)
      const { variants } = g
      return <fieldset className={section} key={g.id}>
        <legend>マテリアル {i + 1}</legend>
        {row.text('label', 'グループ名')}
        {row.text('paramName', 'パラメータ名')}
        {row.text('rendererPath', 'SkinnedMeshRenderer の相対パス')}
        <label className="field">スロット（0 始まり）
          <input type="number" min={0} step={1} value={Number.isNaN(g.materialSlot) ? '' : g.materialSlot}
            onChange={e => set({ ...g, materialSlot: e.target.valueAsNumber })} />
        </label>
        {variants.map((v, j) => {
          const variant = fields(v, value => set({ ...g, variants: replace(variants, j, value) }))
          return <fieldset key={v.id} className={section}>
            <legend>候補 {j + 1}</legend>
            {variant.text('label', '表示名')}
            {variant.text('materialAssetPath', '素材パス（Assets/… .mat）')}
            {remove(g.label + 'の候補 ' + (j + 1), () => set({ ...g, variants: variants.filter(item => item !== v) }))}
          </fieldset>
        })}
        <button onClick={() => {
          const id = nextName('Variant', variants.map(v => v.id))
          set({ ...g, variants: [...variants, { id, label: id, materialAssetPath: '' }] })
        }}><Plus />候補を追加</button>
        {remove('グループ ' + (i + 1), () => change({ ...input, materialSwaps: materialSwaps.filter(item => item !== g) }))}
      </fieldset>
    })}
    <button onClick={addGroup}><Plus />グループを追加</button>

    <h2>小物（{accessories.length}）</h2>
    {accessories.map((a, i) => {
      const row = fields(a, value => change({ ...input, accessories: replace(accessories, i, value) }))
      return <fieldset key={a.id} className={section}>
        <legend>小物 {i + 1}</legend>
        {row.text('label', 'メニュー名')}
        {row.text('paramName', 'パラメータ名')}
        {row.text('objectPath', '相対パス')}
        <div className="row flex-wrap">
          {row.check('defaultOn', '初期表示')}{row.check('synced', '同期')}{row.check('saved', '保存')}
        </div>
        {remove('小物 ' + (i + 1), () => change({ ...input, accessories: accessories.filter(item => item !== a) }))}
      </fieldset>
    })}
    <button onClick={addAccessory}><Plus />小物を追加</button>
  </div>}>
    <div role="status" className="min-w-0 space-y-2 rounded border bg-surface-0 p-3 text-sm">
      <div className="spread flex-wrap">
        <h3>{errors.length ? '設定を修正してください' : '衣装・マテリアル切替'}</h3>
        <span className="rounded border px-2">{input.useModularAvatar ? 'MA 統合' : 'SDK3 直接'}</span>
        <StatusIndicator tone={report.questCompatible ? 'ok' : 'warn'}>
          {report.questCompatible ? 'Quest 互換目安' : 'Quest 要確認'}
        </StatusIndicator>
      </div>
      <div className="spread flex-wrap tabular-nums">
        <strong>同期 {report.syncedBits} / 256 bit</strong>
        <span>メニュー {report.menuControlCount} 項目 · {report.menuPageCount} ページ</span>
      </div>
      {errors.map((msg, i) => <p className="text-destructive break-all" key={i}>エラー　{msg}</p>)}
      {report.warnings.map(msg => <p className="text-warning" key={msg}>注意　{msg}</p>)}
      {report.notes.map(msg => <p className="text-muted-foreground" key={msg}>{msg}</p>)}
    </div>
    <Files files={files} actions={[
      packageAction('OutfitSwap', stem, entries),
      { label: 'ZIP 保存', message: '衣装・マテリアル切替を保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
    ]} />
  </Split>
}
