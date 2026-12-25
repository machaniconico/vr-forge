import type { ProjectAuditReport } from '@/lib/tauriBridge'

// Keep terminators in the comparison so a final newline is a real edit.
export function buildUnifiedDiff(before: string, after: string, path: string): string {
  if (before === after) return ''
  const lines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const a = lines(before), b = lines(after)
  let start = 0, endA = a.length, endB = b.length
  while (start < endA && a[start] === b[start]) start++
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB-- }
  start = Math.max(0, start - 3)
  const context = Math.min(3, a.length - endA)
  endA += context
  endB += context
  const range = (end: number) => `${end === start ? start : start + 1},${end - start}`
  const output = [`--- a/${path}\n+++ b/${path}\n@@ -${range(endA)} +${range(endB)} @@\n`]
  function emit(prefix: string, line: string) {
    output.push(prefix, line)
    if (!line.endsWith('\n')) output.push('\n\\ No newline at end of file\n')
  }
  // Bounded lookahead keeps memory linear even for large, unrelated files.
  let i = start, j = start
  while (i < endA || j < endB) {
    if (i < endA && j < endB && a[i] === b[j]) {
      emit(' ', a[i++])
      j++
    } else {
      let skip = 1
      while (skip <= 8 && !(i + skip < endA && j < endB && a[i + skip] === b[j]) &&
        !(j + skip < endB && i < endA && b[j + skip] === a[i])) skip++
      if (skip <= 8 && i + skip < endA && a[i + skip] === b[j]) {
        while (skip--) emit('-', a[i++])
      } else if (skip <= 8 && j + skip < endB && b[j + skip] === a[i]) {
        while (skip--) emit('+', b[j++])
      } else {
        if (i < endA) emit('-', a[i++])
        if (j < endB) emit('+', b[j++])
      }
    }
  }
  return output.join('')
}

const newline = (s: string) => s.includes('\r\n') ? '\r\n' : '\n'

function matchesValue(current: string | undefined, target: string) {
  if (target === 'True' || target === 'true') return /^(true|1)$/i.test(current ?? '')
  if (target === 'False') return /^(false|0)$/i.test(current ?? '')
  return current === target
}

function setSettings(text: string, section: string, values: Record<string, string>) {
  const keys = Object.keys(values)
  if (!keys.length) return text
  const godot = section === 'xr' || section === 'display'
  const eol = newline(text)
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split(/(?<=\n)/)
  let current = '', insert = -1
  const found = new Set<string>()
  const normalize = (s: string) => godot ? s : s.toLowerCase()
  for (const [i, line] of lines.entries()) {
    const header = line.match(/^\s*\[([^\]]+)\]/)
    if (header) current = normalize(header[1])
    if (current === normalize(section)) insert = i + 1
    const setting = line.match(/^([ \t]*([^=;#\s]+)[ \t]*=[ \t]*)([^;#\r\n]*?)([ \t]*(?:[;#].*)?)(?:\r?\n)?$/)
    if (!setting) continue
    const key = keys.find(k => (current === normalize(section) && normalize(setting[2]) === normalize(k)) ||
      (godot && !current && setting[2] === section + '/' + k))
    if (!key) continue
    found.add(key)
    if (!matchesValue(setting[3], values[key])) lines[i] = setting[1] + values[key] + line.slice(setting[1].length + setting[3].length)
  }
  const missing = keys.filter(k => !found.has(k))
  if (missing.length) {
    const index = insert < 0 ? lines.length : insert
    const prefix = index && !lines[index - 1].endsWith('\n') ? eol : ''
    const header = insert < 0 ? '[' + section + ']' + eol : ''
    lines.splice(index, 0, prefix + header + missing.map(k => k + '=' + values[k]).join(eol) + eol)
  }
  return bom + lines.join('')
}

const headTracking = 'android.hardware.vr.headtracking'
const namespace = 'http://schemas.android.com/apk/res/android'
const headTrackingFeature = (required: boolean) =>
  `    <uses-feature android:name="${headTracking}" android:version="1" android:required="${required}" />`

export function buildUnityAndroidManifest(headTrackingRequired: boolean, includeHandTracking = false) {
  return `<manifest xmlns:android="${namespace}">
${headTrackingFeature(headTrackingRequired)}${includeHandTracking
    ? '\n    <uses-feature android:name="oculus.software.handtracking" android:required="false" />' : ''}
    <application>
        <activity android:name="com.unity3d.player.UnityPlayerActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
                <!-- <category android:name="com.oculus.intent.category.VR" /> -->
            </intent-filter>
            <meta-data android:name="unityplayer.UnityActivity" android:value="true" />
        </activity>
    </application>
</manifest>
`
}

function addTracking(text: string | null) {
  if (text === null) {
    throw new Error('AndroidManifest.xml が見つかりません。Unity Editor の Project Settings → Player → Android → Publishing Settings で Custom Main Manifest を有効にし、再スキャンしてください。')
  }
  const visible = text.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g, m => ' '.repeat(m.length))
  const tag = visible.match(/^\s*<manifest(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/)
  if (!tag || /<!DOCTYPE|<!\[CDATA\[/.test(visible)) throw new Error('AndroidManifest.xml の構造を確認してください。')
  for (const feature of visible.matchAll(/<uses-feature\b[^>]*>/g)) {
    if (/\bandroid:name\s*=\s*["']android\.hardware\.vr\.headtracking["']/.test(feature[0])) return text
  }
  const ns = tag[0].match(/\bxmlns:android\s*=\s*["']([^"']*)["']/)
  if (ns && ns[1] !== namespace) throw new Error('Android の名前空間を確認してください。')
  const eol = newline(text)
  const index = tag[0].length
  const selfClosing = tag[0].endsWith('/>')
  const pos = index - (selfClosing ? 2 : 1)
  const result = text.slice(0, pos) + (ns ? '' : ` xmlns:android="${namespace}"`) + '>' + eol + headTrackingFeature(true) +
    (selfClosing ? eol + '</manifest>' : '') + text.slice(index)
  if ((!selfClosing && !visible.includes('</manifest>')) ||
    (typeof DOMParser !== 'undefined' && new DOMParser().parseFromString(result, 'application/xml').querySelector('parsererror'))) {
    throw new Error('AndroidManifest.xml を解析できませんでした。')
  }
  return result
}

export interface PatchCandidate {
  title: string
  relativePath: string
  transform: (before: string | null) => string
}

export function suggestProjectPatches(report: ProjectAuditReport): PatchCandidate[] {
  const candidates: PatchCandidate[] = []
  if (report.engines.includes('Unreal')) {
    const settings = report.unrealSettings
    const renderer: Record<string, string> = {}
    const changes: string[] = []
    if (!matchesValue(settings['vr.InstancedStereo'], 'True') || !matchesValue(settings['r.ForwardShading'], 'True')) {
      renderer['vr.InstancedStereo'] = 'True'
      renderer['r.ForwardShading'] = 'True'
      changes.push('Instanced Stereo と Forward Shading を有効化')
    }
    if (Object.hasOwn(settings, 'r.MobileHDR') && !matchesValue(settings['r.MobileHDR'], 'False')) {
      renderer['r.MobileHDR'] = 'False'
      changes.push('Mobile HDR を無効化')
    }
    if (changes.length) candidates.push({ title: 'Unreal / ' + changes.join('、'),
      relativePath: 'Config/DefaultEngine.ini',
      transform: before => setSettings(before ?? '', '/Script/Engine.RendererSettings', renderer) })
  }
  if (report.engines.includes('Godot')) {
    const settings = report.godotSettings ?? {}
    const xr: Record<string, string> = {}
    const display: Record<string, string> = {}
    const changes: string[] = []
    if (!matchesValue(settings['xr/openxr/enabled'], 'true') || !matchesValue(settings['xr/shaders/enabled'], 'true')) {
      xr['openxr/enabled'] = 'true'
      xr['shaders/enabled'] = 'true'
      changes.push('OpenXR と XR シェーダーを有効化')
    }
    const foveation = settings['xr/openxr/foveation_level']
    if (foveation !== undefined && foveation !== '2') {
      xr['openxr/foveation_level'] = '2'
      changes.push('フォービエーションを 2 に設定')
    }
    const vsync = settings['display/window/vsync/vsync_mode']
    if (vsync !== undefined && vsync !== '0') {
      display['window/vsync/vsync_mode'] = '0'
      changes.push('VSync を無効化')
    }
    if (changes.length) candidates.push({ title: 'Godot / ' + changes.join('、'), relativePath: 'project.godot',
      transform: before => {
        if (before === null) throw new Error('project.godot が見つかりません。再スキャンしてください。')
        return setSettings(setSettings(before, 'xr', xr), 'display', display)
      } })
  }
  if (report.engines.includes('Unity') && !Object.hasOwn(report.unitySettings, headTracking)) {
    candidates.push({ title: 'Unity Android / 頭部トラッキングを必須にする',
      relativePath: 'Assets/Plugins/Android/AndroidManifest.xml', transform: addTracking })
  }
  return candidates
}
