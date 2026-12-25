import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getPlatformCapabilities } from '@/lib/tauriBridge'
import { CornerDownLeft, Search } from 'lucide-react'
import { buildCommands, filterCommands, type Command, type CommandAction } from '@/core/commands'
import { useAppStore } from '@/store/useAppStore'
import { app, artifact, digits, hub, openGlossaryDrawer, palette, usePalette } from './common'
import { toggleOsc } from './toggleOsc'

export const CAPTURE_EVENT = 'vrforge:capture'

export function perform(action: CommandAction) {
  if (action === 'open-ai') hub()
  else if (action === 'open-glossary') openGlossaryDrawer('')
  else if (action === 'toggle-osc') void toggleOsc()
  else if (action === 'capture') {
    // 3D Lab 表示中は画面を作り直さず、いまの条件のまま撮影する
    const { activeTab, recent: { labScene } } = app()
    if (activeTab === 'lab' && labScene !== 'texture-budget' && labScene !== 'vr-color-lab') window.dispatchEvent(new Event(CAPTURE_EVENT))
    else app().openDeepLink({ targetTab: 'lab', presetParams: { action: 'capture' } })
  } else {
    const work = artifact('新規作品')
    app().saveArtifact(work)
    app().openDeepLink({ targetTab: 'portfolio', presetParams: { artifactId: work.id, panel: 'artifacts' } })
  }
}

/** ドロワーを開く操作は、閉じたあとのフォーカスをドロワー側に任せる */
const opensDrawer = ({ run }: Command) =>
  run.type === 'action' && (run.action === 'open-ai' || run.action === 'open-glossary')

function PaletteDialog() {
  const listening = useAppStore((s) => s.oscListening)
  const commands = useMemo(() => buildCommands({ native: getPlatformCapabilities().oscUdp, oscListening: listening }), [listening])
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => filterCommands(commands, query), [commands, query])
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const ran = useRef(false)

  useLayoutEffect(() => {
    const el = dialog.current!
    const trigger = document.activeElement as HTMLElement | null
    el.showModal()
    return () => {
      el.close()
      // 移動する操作を実行したときは移動先の本文へ。それ以外は呼び出し元へ(ドロワーは閉じると呼び出し元に戻る)
      if (ran.current) requestAnimationFrame(() => document.querySelector<HTMLElement>('main')?.focus())
      else if (trigger?.isConnected) trigger.focus()
    }
  }, [])
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [active, results])

  function run(command: Command | undefined) {
    if (!command) return
    ran.current = !opensDrawer(command)
    palette(false)
    if (command.run.type === 'tab') app().setActiveTab(command.run.tab)
    else if (command.run.type === 'link') app().openDeepLink(command.run.link)
    else perform(command.run.action)
  }

  // 絞り込み中は一致順、未入力時はグループ順
  const groups: { name: string; items: { command: Command; index: number }[] }[] = []
  results.forEach((command, index) => {
    const last = groups.at(-1)
    if (last?.name === command.group) last.items.push({ command, index })
    else groups.push({ name: command.group, items: [{ command, index }] })
  })

  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="コマンドパレット"
      onCancel={(e) => {
        e.preventDefault()
        palette(false)
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) palette(false)
      }}
    >
      <div className="column max-h-[70vh]">
        <div className="row px-4 py-3 border-b">
          <Search aria-hidden />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="palette-list"
            aria-autocomplete="list"
            aria-activedescendant={results[active] ? 'palette-' + active : undefined}
            aria-label="移動先や操作を検索"
            placeholder="移動先や操作を検索"
            className="flex-1"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.ctrlKey && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                palette(false)
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const step = e.key === 'ArrowDown' ? 1 : -1
                if (results.length) setActive((active + step + results.length) % results.length)
              } else if (e.key === 'Enter') {
                e.preventDefault()
                run(results[active])
              } else if (e.key === 'Escape') {
                e.preventDefault()
                palette(false)
              } else if (e.key === 'Tab') e.preventDefault()
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div ref={list} id="palette-list" role="listbox" aria-label="検索結果" className="scroll py-1">
          {groups.map((group) => (
            <div key={group.name + group.items[0].index} role="group" aria-label={group.name}>
              <div aria-hidden className="px-4 pt-2 pb-1 text-[12px] text-text-tertiary">
                {digits(group.name)}
              </div>
              {group.items.map(({ command, index }) => (
                <div
                  key={command.id}
                  id={'palette-' + index}
                  role="option"
                  aria-selected={index === active}
                  className="palette-option"
                  onMouseMove={() => setActive(index)}
                  onClick={() => run(command)}
                >
                  <span className="flex-1 truncate">{digits(command.label)}</span>
                  {index === active && <CornerDownLeft aria-hidden className="text-muted-foreground" />}
                </div>
              ))}
            </div>
          ))}
        </div>
        {!results.length && (
          <p role="status" className="px-4 py-6 text-muted-foreground">
            一致する項目はありません
          </p>
        )}
      </div>
    </dialog>
  )
}

export function CommandPalette() {
  return usePalette((s) => s.open) ? <PaletteDialog /> : null
}
