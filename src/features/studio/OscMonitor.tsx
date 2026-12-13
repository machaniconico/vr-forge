import { useState } from 'react'
import { Waveform } from '@/components/instruments/Waveform'
import type { OscLog } from '@/store/useAppStore'

interface AddressNode {
  children: Map<string, AddressNode>
  address?: string
}

function addressTree(logs: readonly OscLog[]) {
  const root: AddressNode = { children: new Map() }
  for (const address of new Set(logs.map((log) => log.address))) {
    let node = root
    for (const segment of address.split('/').filter(Boolean)) {
      const existing = node.children.get(segment)
      if (existing) node = existing
      else {
        const child: AddressNode = { children: new Map() }
        node.children.set(segment, child)
        node = child
      }
    }
    node.address = address
  }
  return root.children
}

function Branch({ nodes, selected, choose }: {
  nodes: AddressNode['children']; selected?: string; choose: (address: string) => void
}) {
  return <ul className="osc-tree">{Array.from(nodes, ([name, node]) =>
    <li key={name}>
      {node.address ? <button type="button" aria-label={node.address} aria-pressed={selected === node.address} onClick={() => choose(node.address!)}>{name}</button> : <span>{name}</span>}
      {node.children.size > 0 && <Branch nodes={node.children} selected={selected} choose={choose} />}
    </li>
  )}</ul>
}

export function OscMonitor({ logs }: { logs: readonly OscLog[] }) {
  const [selection, choose] = useState<string>()
  const [argument, setArgument] = useState('')
  const address = logs.some((log) => log.address === selection) ? selection : logs.at(-1)?.address
  const messages = logs.filter((log) => log.address === address && !log.error)
  const series = new Map<string, { x: number; y: number }[]>()
  for (const log of messages) {
    log.args.forEach((arg, i) => {
      if (arg.type !== 'float' && arg.type !== 'int') return
      const channel = (i + 1) + ' / ' + (arg.type === 'float' ? 'Float' : 'Int')
      const points = series.get(channel) ?? []
      points.push({ x: log.timestamp_ms, y: arg.value })
      series.set(channel, points)
    })
  }
  const channel = series.has(argument) ? argument : series.keys().next().value
  const points = channel === undefined ? [] : (series.get(channel) ?? []).slice(-120)
  return <section className="osc-monitor chart-section">
    <div>
      <h3>アドレスツリー</h3>
      {logs.length ? <Branch nodes={addressTree(logs)} selected={address} choose={choose} /> : <p>アドレスの記録待ち</p>}
    </div>
    <div className="stack">
      <h3>値の波形</h3>
      {address && <p className="num break-all">{address}</p>}
      {channel ? <>
        <label className="spread">引数番号と型<select value={channel} onChange={(e) => setArgument(e.target.value)}>
          {[...series.keys()].map((name) => <option key={name}>{name}</option>)}
        </select></label>
        <p className="num">最新値 {Number(points.at(-1)?.y.toFixed(4))}</p>
        <Waveform points={points} label="時間 →" unit="" />
      </> : <p>Float / Int の値を待っています。</p>}
    </div>
  </section>
}

// 再生用に同梱する固定トレース。オフセットは先頭パケットからのミリ秒。
const trace = [
  [0, 0.04, 0], [95, 0.15, 0], [212, 0.43, 0], [316, 0.68, 1],
  [441, 0.88, 1], [552, 0.99, 1], [648, 0.98, 1], [764, 0.81, 1],
  [876, 0.55, 1], [990, 0.21, 0], [1104, -0.04, 0], [1240, -0.31, 0],
  [1336, -0.61, 0], [1480, -0.78, 1], [1590, -0.84, 1], [1700, -0.73, 1],
  [1824, -0.44, 1], [1918, -0.18, 0], [2054, 0.02, 0], [2170, 0.01, 0],
] as const
export const sampleOsc = trace.flatMap(([at, axis, jump]) => [
  { at, address: '/input/Vertical', args: [{ type: 'float', value: axis }] as OscLog['args'] },
  { at, address: '/input/Jump', args: [{ type: 'int', value: jump }] as OscLog['args'] },
])
