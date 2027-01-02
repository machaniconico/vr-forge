// pnpm build の後に実行する。Dashboard を含む初期チャンク(静的 import の閉包)に three が無いことを確認する
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'

const dist = new URL('../dist/', import.meta.url)
assert(existsSync(new URL('index.html', dist)), 'dist がありません。先に pnpm build を実行してください')
const html = readFileSync(new URL('index.html', dist), 'utf8')
const read = (name) => readFileSync(new URL('assets/' + name, dist), 'utf8')
// three が window に書くマーカー。minify 後も文字列として残る
const containsThree = (name) => read(name).includes('__THREE__')

const queue = [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((match) => match[1])
assert(queue.length, 'index.html にエントリの script がありません')
const initial = new Set()
while (queue.length) {
  const name = queue.pop()
  if (initial.has(name)) continue
  initial.add(name)
  // 静的 import だけを辿る。動的 import() は `import(` なので一致しない
  for (const match of read(name).matchAll(/(?:\bfrom|\bimport)\s*["']\.\/([^"']+\.js)["']/g)) queue.push(match[1])
}

const all = readdirSync(new URL('assets/', dist)).filter((name) => name.endsWith('.js'))
assert(all.some(containsThree), '検出器が three を見つけられません。マーカーを確認してください')
const leaked = [...initial].filter(containsThree)
assert.deepEqual(leaked, [], '初期チャンクに three が混入しています')
console.log('initial chunks:', [...initial].join(', '))
console.log('three chunks:', all.filter(containsThree).join(', '))

// 350 KiB: Three.js とオフライン USB プレビュー以外の全チャンクに適用する上限
const MAX_CHUNK_BYTES = 350 * 1024
const nonThree = all
  .filter((name) => !containsThree(name))
  .map((name) => ({ name, bytes: Buffer.byteLength(read(name), 'utf8') }))
const largest = nonThree.reduce((max, chunk) => (chunk.bytes > max.bytes ? chunk : max), { name: '-', bytes: 0 })
console.log(`largest non-three chunk: ${largest.name} (${(largest.bytes / 1024).toFixed(1)} KiB)`)
const oversized = nonThree.filter((chunk) => chunk.bytes > MAX_CHUNK_BYTES)
assert.deepEqual(
  oversized.map((chunk) => `${chunk.name} (${(chunk.bytes / 1024).toFixed(1)} KiB)`),
  [],
  `350 KiB を超える非 three チャンクがあります: ${oversized.map((chunk) => `${chunk.name} (${(chunk.bytes / 1024).toFixed(1)} KiB)`).join(', ')}`,
)
