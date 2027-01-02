import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import {
  evaluateWorkspaceSmoke,
  extractNewLines,
  formatSmokeSummary,
  parseE2eArgs,
  resolveDistFile,
  WORKSPACES,
} from '../../scripts/verify-e2e-lib.mjs'

const script = fileURLToPath(new URL('../../scripts/verify-e2e.mjs', import.meta.url))

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'vr-forge-e2e-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('parseE2eArgs defaults to all seven workspaces', () => {
  assert.deepEqual(WORKSPACES, ['dashboard', 'lab', 'calculators', 'studio', 'devices', 'academy', 'portfolio'])
  assert.deepEqual(parseE2eArgs([]), {
    dist: 'dist', screenshotDir: undefined, timeoutMs: 20_000, workspaces: WORKSPACES, help: false,
  })
})

test('parseE2eArgs accepts all options and preserves workspace order', () => {
  assert.deepEqual(parseE2eArgs([
    '--dist', 'build output', '--screenshot-dir', 'shots', '--timeout-ms', '3000',
    '--workspaces', 'portfolio, lab', '--help',
  ]), { dist: 'build output', screenshotDir: 'shots', timeoutMs: 3000, workspaces: ['portfolio', 'lab'], help: true })
  assert.equal(parseE2eArgs(['-h']).help, true)
})

test('parseE2eArgs rejects unknown flags and missing option values', () => {
  assert.throws(() => parseE2eArgs(['--unexpected']), /Unknown option.*--unexpected/)
  for (const flag of ['--dist', '--screenshot-dir', '--timeout-ms', '--workspaces']) {
    assert.throws(() => parseE2eArgs([flag]), /Missing value/)
    assert.throws(() => parseE2eArgs([flag, '--help']), /Missing value/)
  }
})

test('parseE2eArgs accepts the maximum Node timer delay', () => {
  assert.equal(parseE2eArgs(['--timeout-ms', '2147483647']).timeoutMs, 2_147_483_647)
})

test('parseE2eArgs rejects bad timeouts', () => {
  for (const value of ['0', '-1', '3.5', '2e4', 'slow', '2147483648', '9007199254740992']) {
    assert.throws(() => parseE2eArgs(['--timeout-ms', value]), /positive integer <= 2147483647/)
  }
})

test('parseE2eArgs rejects unknown, duplicate, and empty workspaces', () => {
  assert.throws(() => parseE2eArgs(['--workspaces', 'lab,unknown']), /Unknown workspace.*unknown/)
  assert.throws(() => parseE2eArgs(['--workspaces', 'lab, lab']), /Duplicate workspace.*lab/)
  assert.throws(() => parseE2eArgs(['--workspaces', 'lab,,studio']), /Empty workspace/)
  assert.throws(() => parseE2eArgs(['--workspaces', '']), /Missing value|Empty workspace/)
})

test('resolveDistFile serves index and nested assets with their MIME types', (t) => {
  const dir = tempDir(t)
  const index = join(dir, 'index.html')
  writeFileSync(index, '<!doctype html>')
  assert.deepEqual(resolveDistFile(dir, '/'), { filePath: index, contentType: 'text/html; charset=utf-8' })
  assert.deepEqual(resolveDistFile(dir, '/index.html'), resolveDistFile(dir, '/'))

  mkdirSync(join(dir, 'assets', 'nested'), { recursive: true })
  for (const [extension, contentType] of Object.entries({
    js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
    json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
    webp: 'image/webp', woff2: 'font/woff2', woff: 'font/woff', wasm: 'application/wasm', glb: 'model/gltf-binary',
  })) {
    const filePath = join(dir, 'assets', 'nested', `file name.${extension}`)
    writeFileSync(filePath, '')
    const requestPath = `/assets/nested/file%20name.${extension}?v=1#fragment`
    assert.deepEqual(resolveDistFile(dir, requestPath), { filePath, contentType })
  }
})

test('resolveDistFile falls back for SPA routes and rejects missing assets', (t) => {
  const dir = tempDir(t)
  assert.equal(resolveDistFile(dir, '/studio'), null)
  writeFileSync(join(dir, 'index.html'), '<!doctype html>')
  assert.deepEqual(resolveDistFile(dir, '/studio/tool/?mode=print#section'), resolveDistFile(dir, '/'))
  assert.equal(resolveDistFile(dir, '/assets/missing.js'), null)
})

test('resolveDistFile rejects traversal, malformed paths, and symlinks outside dist', (t) => {
  const dir = tempDir(t)
  const dist = join(dir, 'dist')
  const outside = join(dir, 'private.txt')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.html'), '<!doctype html>')
  writeFileSync(outside, 'outside dist')
  symlinkSync(outside, join(dist, 'linked'))

  for (const requestPath of [
    '/../private.txt', '/%2e%2e/private.txt', '/%2e%2e%2fprivate.txt', '/..%5cprivate.txt',
    '/%2e%2e/route', '/invalid%ZZ', '/invalid%00name', '/linked',
  ]) {
    assert.equal(resolveDistFile(dist, requestPath), null, requestPath)
  }
})

test('extractNewLines handles cumulative output, resets, and truncation', () => {
  assert.deepEqual(extractNewLines('one\n', 'one\r\n\r\ntwo\nthree\n'), ['two', 'three'])
  assert.deepEqual(extractNewLines('', '\nfirst\n'), ['first'])
  assert.deepEqual(extractNewLines('one\n', 'one\n'), [])
  assert.deepEqual(extractNewLines('one\ntwo\n', 'new\n'), ['new'])
  assert.deepEqual(extractNewLines('one\ntwo\n', 'one\n'), ['one'])
  assert.deepEqual(extractNewLines('one\n', ''), [])
  assert.deepEqual(extractNewLines('No errors\n', 'ReferenceError: missing\n'), ['ReferenceError: missing'])
})

const smoke = (overrides = {}) => evaluateWorkspaceSmoke({
  workspace: 'dashboard', bodyText: 'Dashboard is ready to use', pageErrors: [], consoleErrors: [], ...overrides,
})

test('evaluateWorkspaceSmoke passes rendered pages and ignores benign log lines', () => {
  const expected = { workspace: 'dashboard', ok: true, issues: [] }
  assert.deepEqual(smoke(), expected)
  assert.deepEqual(smoke({
    bodyText: '12345678901234567890',
    pageErrors: ['  No errors. ', ''],
    consoleErrors: ['No console messages', '[warning] Software renderer'],
  }), expected)
})

test('evaluateWorkspaceSmoke flags blank pages and the ErrorBoundary message', () => {
  assert.match(smoke({ bodyText: ' \n ' }).issues[0], /shorter than 20/)
  const result = smoke({ bodyText: 'Dashboard render failed: ワークスペースを表示できません' })
  assert.equal(result.ok, false)
  assert.deepEqual(result.issues, ['ワークスペースを表示できません'])
})

test('evaluateWorkspaceSmoke reports page errors and error-level console lines', () => {
  const result = smoke({
    pageErrors: ['No errors', 'exception in callback'],
    consoleErrors: ['[info] Ready', '[ERROR] Resource failed', 'Uncaught TypeError: undefined', 'SyntaxError: invalid'],
  })
  assert.equal(result.ok, false)
  assert.deepEqual(result.issues, [
    'Page error: exception in callback',
    'Console error: [ERROR] Resource failed',
    'Console error: Uncaught TypeError: undefined',
    'Console error: SyntaxError: invalid',
  ])
})

test('formatSmokeSummary reports all-pass and partial-fail results', () => {
  const dashboard = smoke()
  const lab = smoke({ workspace: 'lab', pageErrors: ['failed'] })
  assert.equal(formatSmokeSummary([dashboard]), 'PASS dashboard\nPASS 1/1 workspaces passed')
  assert.equal(formatSmokeSummary([dashboard, lab]), 'PASS dashboard\nFAIL lab: Page error: failed\nFAIL 1/2 workspaces passed')
})

function runCli(...args) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 5000 })
  assert.ifError(result.error)
  return result
}

test('CLI help exits 0 and prints usage on stdout', () => {
  const result = runCli('--help')
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /^usage:/i)
  assert.equal(result.stderr, '')
})

test('CLI invalid arguments exit 2 and print an error and usage on stderr', () => {
  const result = runCli('--unknown')
  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /Unknown option.*--unknown/)
  assert.match(result.stderr, /^usage:/im)
  assert.equal(result.stdout, '')
})

test('CLI missing index.html exits 1 with a Japanese error on stderr', (t) => {
  const result = runCli('--dist', tempDir(t))
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /index\.html.*見つかりません/)
  assert.equal(result.stdout, '')
})

function fakeBrowser(t, timeoutMs) {
  const dir = tempDir(t)
  const log = join(dir, 'browser.log')
  writeFileSync(join(dir, 'index.html'), '<!doctype html>')
  writeFileSync(log, '')
  writeFileSync(join(dir, 'agent-browser'), `#!/bin/sh
[ "$1" = --session ] || exit 2
case "$3" in
  open) sleep 0.05 ;;
  set)
    if [ "$IGNORE_TERM" = 1 ]; then trap '' TERM; fi
    printf 'set %s\\n' "$2" >> "$BROWSER_LOG"
    if [ "$IGNORE_TERM" = 1 ]; then sleep 60; else exec sleep 0.5; fi ;;
  close)
    sleep 1.1
    printf 'closed %s\\n' "$2" >> "$BROWSER_LOG" ;;
esac
`, { mode: 0o755 })

  return {
    args: [script, '--dist', dir, '--workspaces', 'dashboard', '--timeout-ms', String(timeoutMs)],
    env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, BROWSER_LOG: log },
    readLog: () => readFileSync(log, 'utf8'),
  }
}

test('CLI lets browser cleanup finish with a 1 ms command timeout', (t) => {
  const { args, env, readLog } = fakeBrowser(t, 1)
  const result = spawnSync(process.execPath, args, { env, encoding: 'utf8', timeout: 5000 })

  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stdout, /agent-browser open: .*ETIMEDOUT/)
  assert.equal(result.stderr, '')
  assert.match(readLog(), /^closed vr-forge-smoke-\S+\n$/)
})

for (const [signal, exitCode] of [['SIGINT', 130], ['SIGTERM', 143]]) {
  async function checkShutdown(t, ignoreTerm) {
    const { args, env, readLog } = fakeBrowser(t, ignoreTerm ? 60_000 : 1000)
    env.IGNORE_TERM = ignoreTerm ? '1' : '0'
    const child = spawn(process.execPath, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })
    await once(child, 'spawn')
    const closed = new Promise((resolve) => child.once('close', resolve))

    try {
      let sessionId
      while (!sessionId) {
        assert.ok(child.exitCode === null && child.signalCode === null, stderr)
        sessionId = /^set (\S+)$/m.exec(readLog())?.[1]
        if (!sessionId) await delay(10, undefined, { signal: t.signal })
      }

      assert.equal(child.kill(signal), true)
      assert.deepEqual(await once(child, 'close', { signal: t.signal }), [exitCode, null], stderr)
      assert.equal(stderr, '')
      assert.equal(readLog(), `set ${sessionId}\nclosed ${sessionId}\n`)
    } finally {
      child.kill('SIGKILL')
      await closed
    }
  }

  test(`CLI closes the active browser session on ${signal}`, { timeout: 5000 }, (t) => checkShutdown(t, false))
  test(`CLI closes on ${signal} when set ignores SIGTERM`, { timeout: 5000 }, (t) => checkShutdown(t, true))
}
