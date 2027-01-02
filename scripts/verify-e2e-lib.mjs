import { realpathSync, statSync } from 'node:fs'
import { extname, isAbsolute, relative, resolve, sep } from 'node:path'

export const MAX_TIMEOUT_MS = 2_147_483_647
export const WORKSPACES = Object.freeze(['dashboard', 'lab', 'calculators', 'studio', 'devices', 'academy', 'portfolio'])

const MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
  ['.wasm', 'application/wasm'],
  ['.glb', 'model/gltf-binary'],
])

export function parseE2eArgs(argv) {
  const options = { dist: 'dist', screenshotDir: undefined, timeoutMs: 20_000, workspaces: [...WORKSPACES], help: false }

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === '--help' || flag === '-h') {
      options.help = true
      continue
    }
    if (!['--dist', '--screenshot-dir', '--timeout-ms', '--workspaces'].includes(flag)) {
      throw new Error(`Unknown option: ${flag}`)
    }
    const value = argv[++i]
    if (!value || value.startsWith('--') || value === '-h') throw new Error(`Missing value for ${flag}`)

    switch (flag) {
      case '--dist':
        options.dist = value
        break
      case '--screenshot-dir':
        options.screenshotDir = value
        break
      case '--timeout-ms': {
        const timeoutMs = Number(value)
        if (!/^\d+$/.test(value) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) {
          throw new Error(`Invalid --timeout-ms: expected a positive integer <= ${MAX_TIMEOUT_MS}, got ${value}`)
        }
        options.timeoutMs = timeoutMs
        break
      }
      case '--workspaces': {
        const names = value.split(',').map((name) => name.trim())
        const seen = new Set()
        for (const name of names) {
          if (!name) throw new Error('Empty workspace name in --workspaces')
          if (!WORKSPACES.includes(name)) throw new Error(`Unknown workspace: ${name}`)
          if (seen.has(name)) throw new Error(`Duplicate workspace: ${name}`)
          seen.add(name)
        }
        options.workspaces = names
        break
      }
    }
  }
  return options
}

export function resolveDistFile(distDir, requestPath) {
  let pathname
  let root
  try {
    pathname = decodeURIComponent(requestPath.split(/[?#]/, 1)[0]).replaceAll('\\', '/')
    root = realpathSync(distDir)
  } catch {
    return null
  }
  if (pathname.includes('\0') || pathname.split('/').includes('..')) return null

  const extension = extname(pathname).toLowerCase()
  const candidates = [resolve(root, `./${pathname}`)]
  if (!extension) candidates.push(resolve(root, 'index.html'))

  for (const candidate of candidates) {
    let filePath
    try {
      filePath = realpathSync(candidate)
      const fromRoot = relative(root, filePath)
      if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return null
      if (!statSync(filePath).isFile()) continue
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue
      return null
    }
    return { filePath, contentType: MIME_TYPES.get(extname(candidate).toLowerCase()) ?? 'application/octet-stream' }
  }
  return null
}

function nonEmptyLines(output) {
  return output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
}

export function extractNewLines(previousText, currentText) {
  const previous = nonEmptyLines(previousText)
  const current = nonEmptyLines(currentText)
  return previous.every((line, index) => line === current[index]) ? current.slice(previous.length) : current
}

export const WORKSPACE_ERROR_TEXT = 'ワークスペースを表示できません'

export function evaluateWorkspaceSmoke({ workspace, bodyText, pageErrors, consoleErrors }) {
  const issues = []
  const isDiagnostic = (line) => line.trim() && !/^No (errors|console messages)[.!]?$/i.test(line.trim())
  if (bodyText.trim().length < 20) issues.push('Body text is shorter than 20 characters')
  if (bodyText.includes(WORKSPACE_ERROR_TEXT)) issues.push(WORKSPACE_ERROR_TEXT)

  for (const line of pageErrors.filter(isDiagnostic)) issues.push(`Page error: ${line}`)
  for (const line of consoleErrors.filter(isDiagnostic)) {
    if (/\[error\]|\b(Uncaught|TypeError|ReferenceError|RangeError|SyntaxError)\b/i.test(line)) {
      issues.push(`Console error: ${line}`)
    }
  }
  return { workspace, ok: issues.length === 0, issues }
}

export function formatSmokeSummary(results) {
  const failed = results.filter(({ ok }) => !ok).length
  return [
    ...results.map(({ workspace, ok, issues }) => ok ? `PASS ${workspace}` : `FAIL ${workspace}: ${issues.join('; ')}`),
    `${failed ? 'FAIL' : 'PASS'} ${results.length - failed}/${results.length} workspaces passed`,
  ].join('\n')
}
