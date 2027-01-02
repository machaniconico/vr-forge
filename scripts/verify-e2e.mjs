import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { constants } from 'node:os'
import { join, resolve } from 'node:path'
import {
  evaluateWorkspaceSmoke,
  extractNewLines,
  formatSmokeSummary,
  parseE2eArgs,
  resolveDistFile,
  WORKSPACE_ERROR_TEXT,
  WORKSPACES,
} from './verify-e2e-lib.mjs'

const usage = `Usage: node scripts/verify-e2e.mjs [options]
  --dist <path>              Build directory (default: dist)
  --screenshot-dir <path>    Save a PNG for each workspace
  --timeout-ms <integer>     Timeout per browser command (default: 20000)
  --workspaces <list>        Comma-separated subset (default: ${WORKSPACES.join(',')})
  --help, -h                 Show this help`

const navLabels = {
  dashboard: 'Dashboard',
  lab: '3D Lab',
  calculators: 'Calculators',
  studio: 'Tool Studio',
  devices: 'Devices',
  academy: 'Academy',
  portfolio: 'Portfolio Studio',
}

function workspaceReady(workspace) {
  return `(() => {
    const main = document.querySelector('main')
    if (!main || location.hash !== ${JSON.stringify(`#${workspace}`)}) return false
    if (main.innerText.includes(${JSON.stringify(WORKSPACE_ERROR_TEXT)})) return true
    const active = document.querySelector('nav button[aria-current="page"]')
    return active?.getAttribute('aria-label') === ${JSON.stringify(navLabels[workspace])}
      && main.innerText.trim().length > 0
      && !main.querySelector(':scope > [role="status"][aria-label="読み込み中"]')
  })()`
}

async function runBrowserCommand(sessionId, timeoutMs, signal, ...args) {
  signal?.throwIfAborted()
  // A shell wrapper's descendants can keep the output pipes open after it dies.
  const detached = process.platform !== 'win32'
  const activeChild = spawn('agent-browser', ['--session', sessionId, ...args], {
    detached,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  activeChild.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk })
  activeChild.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })

  function killCommand() {
    if (!activeChild.pid) return
    if (!detached) return activeChild.kill('SIGKILL')
    try {
      process.kill(-activeChild.pid, 'SIGKILL')
    } catch (error) {
      if (error.code !== 'ESRCH') throw error
    }
  }

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    killCommand()
  }, timeoutMs)
  signal?.addEventListener('abort', killCommand, { once: true })
  try {
    const [status, killedBy] = await once(activeChild, 'close')
    if (timedOut) throw new Error('spawn agent-browser ETIMEDOUT')
    if (status !== 0) throw new Error(stderr.trim() || stdout.trim() || killedBy || String(status))
    return stdout
  } catch (error) {
    throw new Error(`agent-browser ${args[0]}: ${error.message}`)
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', killCommand)
  }
}

async function runBrowserSmoke({ port, screenshotDir, sessionId, timeoutMs, workspaces, signal }) {
  const browser = (...args) => runBrowserCommand(sessionId, timeoutMs, signal, ...args)

  let viewportSet = false
  let previousErrors = ''
  let previousConsole = ''
  const results = []
  for (const workspace of workspaces) {
    const issues = []
    async function check(action) {
      try {
        return await action()
      } catch (error) {
        signal.throwIfAborted()
        issues.push(error.message)
        return undefined
      }
    }
    if ((await check(() => browser('open', `http://127.0.0.1:${port}/#${workspace}`))) === undefined) {
      results.push({ workspace, ok: false, issues })
      continue
    }
    if (!viewportSet) {
      viewportSet = true
      await check(() => browser('set', 'viewport', '1440', '900'))
    }
    await check(() => browser('wait', '--load', 'domcontentloaded'))
    await check(() => browser('wait', '--fn', workspaceReady(workspace)))
    const bodyText = (await check(async () => {
      const output = await browser('--json', 'eval', "document.body ? document.body.innerText : ''")
      const text = JSON.parse(output).data?.result
      if (typeof text !== 'string') throw new Error('agent-browser eval did not return body text')
      return text
    })) ?? ''
    if (screenshotDir) await check(() => browser('screenshot', join(screenshotDir, `${workspace}.png`)))
    const errors = await check(() => browser('errors'))
    const consoleOutput = await check(() => browser('console'))
    const smoke = evaluateWorkspaceSmoke({
      workspace,
      bodyText,
      pageErrors: extractNewLines(previousErrors, errors ?? ''),
      consoleErrors: extractNewLines(previousConsole, consoleOutput ?? ''),
    })
    previousErrors = errors ?? previousErrors
    previousConsole = consoleOutput ?? previousConsole
    issues.push(...smoke.issues)
    results.push({ workspace, ok: issues.length === 0, issues })
  }
  return results
}

async function main(argv) {
  let options
  try {
    options = parseE2eArgs(argv)
  } catch (error) {
    console.error(`${error.message}\n${usage}`)
    return 2
  }
  if (options.help) {
    console.log(usage)
    return 0
  }

  const distDir = resolve(options.dist)
  if (!resolveDistFile(distDir, '/index.html')) {
    console.error(`${join(distDir, 'index.html')} が見つかりません。先に pnpm build を実行してください。`)
    return 1
  }
  const screenshotDir = options.screenshotDir && resolve(options.screenshotDir)
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })

  const server = createServer(async (request, response) => {
    const file = resolveDistFile(distDir, request.url)
    if (!file) {
      response.writeHead(404).end('Not found')
      return
    }
    try {
      const body = await readFile(file.filePath)
      response.writeHead(200, { 'Content-Type': file.contentType, 'Content-Length': body.length }).end(body)
    } catch {
      response.writeHead(500).end('Could not read dist file')
    }
  })

  const sessionId = `vr-forge-smoke-${randomUUID()}`
  const shutdown = new AbortController()
  let signalExitCode
  let results
  let cleanupError
  function onSignal(signal) {
    if (shutdown.signal.aborted) return
    signalExitCode = 128 + constants.signals[signal]
    shutdown.abort()
  }

  process.on('SIGINT', onSignal)
  process.on('SIGTERM', onSignal)
  try {
    const listening = once(server, 'listening', { signal: shutdown.signal })
    server.listen(0, '127.0.0.1')
    await listening
    results = await runBrowserSmoke({
      ...options, screenshotDir, sessionId, port: server.address().port, signal: shutdown.signal,
    })
  } catch (error) {
    if (error !== shutdown.signal.reason) throw error
  } finally {
    try {
      await new Promise((done) => {
        server.closeAllConnections()
        server.close(done)
      })
      // Session cleanup must outlive cancellation and short command timeouts.
      try {
        await runBrowserCommand(sessionId, Math.max(options.timeoutMs, 10_000), undefined, 'close')
      } catch (error) {
        cleanupError = error.message
      }
    } finally {
      process.off('SIGINT', onSignal)
      process.off('SIGTERM', onSignal)
    }
  }

  if (signalExitCode !== undefined) {
    if (cleanupError) console.error(cleanupError)
    return signalExitCode
  }
  console.log(formatSmokeSummary(results))
  if (cleanupError) console.error(cleanupError)
  return cleanupError || results.some(({ ok }) => !ok) ? 1 : 0
}

try {
  process.exitCode = await main(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
