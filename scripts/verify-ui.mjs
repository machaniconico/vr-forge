import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
const colors = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+):\s*#([\da-f]{6});/gi)].map(([, key, hex]) => [key, hex]),
)
function luminance(name) {
  const rgb = colors[name]
    .match(/../g)
    .map((h) => parseInt(h, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}
for (const ink of [
  'foreground',
  'muted-foreground',
  'accent',
  'warning',
  'success',
  'destructive',
  'border-strong',
]) {
  const values = ['background', 'card', 'muted'].map((surface) => {
    const ratio = (luminance(ink) + 0.05) / (luminance(surface) + 0.05)
    assert(ratio >= (ink === 'border-strong' ? 3 : 4.5), ink + ' / ' + surface)
    return ratio.toFixed(2)
  })
  console.log(ink, ...values)
}
for (const [pattern, ...args] of [
  [String.raw`[\x{2014}\x{2015}]`, 'src', 'src-tauri/src', 'index.html'],
  [
    String.raw`\b(bg|text|border|ring|fill|stroke)-(slate|gray|zinc|neutral|red|amber|green|emerald|cyan|sky|blue|indigo|violet|purple)-\d`,
    'src',
  ],
  ['dark:|prefers-color-scheme', 'src', '--glob', '!src/core/portfolioBuilder.ts'],
  [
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
]) {
  const result = spawnSync('rg', ['-n', pattern, ...args], {
    stdio: 'inherit',
    cwd: new URL('../', import.meta.url),
  })
  assert.equal(result.status, 1, pattern)
  console.log('0 matches', pattern)
}
