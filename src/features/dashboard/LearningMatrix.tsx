import { useMemo, useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { app, digits } from '@/components/ui/common'
import { KIND_LABEL, STATE_LABEL, learningMatrix, type MatrixCell } from '@/core/learningMatrix'
import { useAppStore } from '@/store/useAppStore'

const moves: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
}

function Mark({ cell }: { cell: MatrixCell }) {
  if (cell.state === 'done') return <Check aria-hidden />
  if (cell.state === 'wrong') return <X aria-hidden />
  return (
    <span aria-hidden className="num text-[12px]">
      {cell.number}
    </span>
  )
}

export function LearningMatrix() {
  const input = useAppStore(
    useShallow((s) => ({
      completedLessonIds: s.completedLessonIds,
      quizAnswers: s.quizAnswers,
      drillAnswers: s.drillAnswers,
    })),
  )
  const rows = useMemo(() => learningMatrix(input), [input])
  const done = rows.flatMap((row) => row.cells).filter((cell) => cell.state === 'done').length
  const total = rows.reduce((sum, row) => sum + row.cells.length, 0)
  // 60 マスで Tab の停止点は 1 つ。マス間は矢印キーで移動する
  const [[row, column], focusCell] = useState<[number, number]>([0, 0])
  const table = useRef<HTMLTableElement>(null)

  function move(event: React.KeyboardEvent, r: number, c: number) {
    const width = rows[r].cells.length
    let next: [number, number]
    if (event.key === 'Home') next = [r, 0]
    else if (event.key === 'End') next = [r, width - 1]
    else if (moves[event.key]) {
      const [dr, dc] = moves[event.key]
      next = [Math.max(0, Math.min(rows.length - 1, r + dr)), Math.max(0, Math.min(width - 1, c + dc))]
    } else return
    event.preventDefault()
    focusCell(next)
    table.current?.querySelector<HTMLButtonElement>(`[data-cell="${next[0]}-${next[1]}"]`)?.focus()
  }

  const starts = (kind: MatrixCell['kind'], index: number) =>
    index > 0 && rows[0].cells[index - 1].kind !== kind ? ' pl-3' : ' pl-1'

  return (
    <section aria-labelledby="matrix-heading" className="panel pad stack col-span-7">
      <div className="spread">
        <h2 id="matrix-heading">学習マトリクス</h2>
        <span className="num text-muted-foreground">
          {done} / {total}
        </span>
      </div>
      <div className="overflow-auto p-1">
        <table ref={table} role="grid" aria-labelledby="matrix-heading" className="!w-auto">
          <thead>
            <tr aria-hidden>
              <th className="!static !bg-transparent !border-0 !p-0" />
              {(['lesson', 'quiz', 'drill'] as const).map((kind) => (
                <th
                  key={kind}
                  colSpan={rows[0].cells.filter((cell) => cell.kind === kind).length}
                  className={'!static !bg-transparent !border-0 !py-0 !text-[12px] ' + (kind === 'lesson' ? '!pl-1' : '!pl-3')}
                >
                  {KIND_LABEL[kind]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((line, r) => (
              <tr key={line.trackId} className="hover:!bg-transparent">
                <th scope="row" className="!border-0 !py-0.5 !pl-0 !pr-2 whitespace-nowrap">
                  {digits(line.label)}
                </th>
                {line.cells.map((cell, c) => {
                  const name = `${line.label} ${KIND_LABEL[cell.kind]} ${cell.number}: ${cell.title}、${STATE_LABEL[cell.state]}`
                  return (
                    <td key={cell.id} className={'!border-0 !py-0.5 !pr-0' + starts(cell.kind, c)}>
                      <button
                        className="matrix-cell"
                        data-state={cell.state}
                        data-cell={r + '-' + c}
                        tabIndex={r === row && c === column ? 0 : -1}
                        aria-label={name}
                        title={name}
                        onFocus={() => focusCell([r, c])}
                        onKeyDown={(event) => move(event, r, c)}
                        onClick={() => app().openDeepLink(cell.deepLink)}
                      >
                        <Mark cell={cell} />
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row text-[12px] text-muted-foreground !gap-4">
        <span className="row !gap-1">
          <Check className="text-success" />
          完了
        </span>
        <span className="row !gap-1">
          <X className="text-warning" />
          誤答
        </span>
        <span>数字は未着手</span>
      </div>
    </section>
  )
}
