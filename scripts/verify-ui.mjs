import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const css = read('src/styles/tokens.css')
const declared = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+):\s*(#[\da-f]{6}|var\(--color-[\w-]+\));/gi)].map(([, key, value]) => [
    key,
    value,
  ]),
)
function color(name) {
  const value = declared[name]
  assert(value, 'token がありません: --color-' + name)
  const alias = value.match(/^var\(--color-([\w-]+)\)$/)
  return alias ? color(alias[1]) : value
}
function luminance(name) {
  const rgb = color(name)
    .slice(1)
    .match(/../g)
    .map((h) => parseInt(h, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}
function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}
function check(ink, surface, minimum) {
  const ratio = contrast(ink, surface)
  assert(ratio >= minimum, `${ink} / ${surface}: ${ratio.toFixed(2)} < ${minimum}`)
  return ratio.toFixed(2)
}

// token-contrast: 文字 4.5:1、操作部品の境界と図形 3:1、アクセント上の文字 4.5:1
const surfaces = ['surface-0', 'surface-1', 'surface-2', 'surface-3']
const text = ['foreground', 'muted-foreground', 'text-tertiary', 'accent', 'success', 'warning', 'destructive']
const graphics = ['border-strong', 'temper-d', 'temper-c', 'temper-b', 'temper-a', 'temper-s']
for (const ink of text) console.log(ink, ...surfaces.map((surface) => check(ink, surface, 4.5)))
for (const ink of graphics) console.log(ink, ...surfaces.map((surface) => check(ink, surface, 3)))
console.log(
  'on-accent',
  ...['accent', 'accent-hover', 'accent-pressed'].map((surface) => check('on-accent', surface, 4.5)),
)
for (const [legacy, surface] of [
  ['background', 'surface-1'],
  ['card', 'surface-2'],
  ['muted', 'surface-3'],
]) {
  assert.equal(color(legacy), color(surface), `--color-${legacy} は ${surface} の別名`)
}

// master-token-sync: MASTER.md の表と tokens.css の実値が一致する
const master = read('design-system/vr-forge/MASTER.md')
const documented = Object.fromEntries(
  [...master.matchAll(/^\|\s*`--color-([\w-]+)`\s*\|\s*`(#[\da-f]{6})`/gim)].map(([, key, hex]) => [key, hex]),
)
const literal = Object.entries(declared).filter(([, value]) => value.startsWith('#'))
for (const [key, hex] of literal) {
  assert.equal(documented[key]?.toUpperCase(), hex.toUpperCase(), 'MASTER.md と不一致: --color-' + key)
}
assert.equal(Object.keys(documented).length, literal.length, 'MASTER.md に tokens.css にない色があります')
console.log('MASTER.md sync', literal.length, 'colors')

for (const [name, pattern, ...args] of [
  ['no-em-dash', String.raw`[\x{2014}\x{2015}]`, 'src', 'src-tauri/src', 'design-system', 'index.html'],
  [
    'no-default-palette',
    String.raw`\b(bg|text|border|ring|fill|stroke)-(slate|gray|zinc|neutral|red|amber|green|emerald|cyan|sky|blue|indigo|violet|purple)-\d`,
    'src',
  ],
  ['single-theme', 'dark:|prefers-color-scheme', 'src', '--glob', '!src/core/portfolioBuilder.ts'],
  [
    'no-raw-hex',
    String.raw`#[0-9a-fA-F]{3,8}\b`,
    'src',
    '--glob',
    '!src/styles/tokens.css',
    '--glob',
    '!src/features/lab/sceneColors.ts',
    '--glob',
    '!src/core/portfolioBuilder.ts',
    '--glob',
    '!**/__tests__/**',
  ],
  ['no-transition-all', String.raw`transition(-property)?:\s*['"]?all\b|\btransition-all\b`, 'src'],
  ['no-scale-0', String.raw`scale(3d|X|Y)?\(\s*0\s*[,)]|\bscale-0\b`, 'src'],
]) {
  const result = spawnSync('rg', ['-n', pattern, ...args], { stdio: 'inherit', cwd: root })
  assert.equal(result.status, 1, name)
  console.log('0 matches', name)
}
