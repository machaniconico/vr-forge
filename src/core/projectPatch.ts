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

function enableSettings(text: string, section: string, keys: string[], value: string) {
  const eol = newline(text)
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : ''
  const lines = text.slice(bom.length).split(/(?<=\n)/)
  let current = '', insert = -1
  const found = new Set<string>()
  const normalize = (s: string) => section === 'xr' ? s : s.toLowerCase()
  for (const [i, line] of lines.entries()) {
    const header = line.match(/^\s*\[([^\]]+)\]/)
    if (header) current = normalize(header[1])
    if (current === normalize(section)) insert = i + 1
    const setting = line.match(/^([ \t]*([^=;#\s]+)[ \t]*=[ \t]*)([^;#\r\n]*?)([ \t]*(?:[;#].*)?)(?:\r?\n)?$/)
    if (!setting) continue
    const key = keys.find(k => (current === normalize(section) && normalize(setting[2]) === normalize(k)) ||
      (section === 'xr' && !current && setting[2] === 'xr/' + k))
    if (!key) continue
    found.add(key)
    if (!/^(true|1)$/i.test(setting[3])) lines[i] = setting[1] + value + line.slice(setting[1].length + setting[3].length)
  }
  const missing = keys.filter(k => !found.has(k))
  if (missing.length) {
    const index = insert < 0 ? lines.length : insert
    const prefix = index && !lines[index - 1].endsWith('\n') ? eol : ''
    const header = insert < 0 ? '[' + section + ']' + eol : ''
    lines.splice(index, 0, prefix + header + missing.map(k => k + '=' + value).join(eol) + eol)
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
  const enabled = (value?: string) => /^(true|1)$/i.test(value ?? '')
  const stereo = ['vr.InstancedStereo', 'r.ForwardShading']
  if (report.engines.includes('Unreal') && stereo.some(k => !enabled(report.unrealSettings[k]))) {
    candidates.push({ title: 'Unreal / Instanced Stereo と Forward Shading を有効化',
      relativePath: 'Config/DefaultEngine.ini',
      transform: before => enableSettings(before ?? '', '/Script/Engine.RendererSettings', stereo, 'True') })
  }
  const xr = ['openxr/enabled', 'shaders/enabled']
  if (report.engines.includes('Godot') && xr.some(k => !enabled(report.godotSettings?.['xr/' + k]))) {
    candidates.push({ title: 'Godot / OpenXR と XR シェーダーを有効化', relativePath: 'project.godot',
      transform: before => {
        if (before === null) throw new Error('project.godot が見つかりません。再スキャンしてください。')
        return enableSettings(before, 'xr', xr, 'true')
      } })
  }
  if (report.engines.includes('Unity') && !Object.hasOwn(report.unitySettings, headTracking)) {
    candidates.push({ title: 'Unity Android / 頭部トラッキングを必須にする',
      relativePath: 'Assets/Plugins/Android/AndroidManifest.xml', transform: addTracking })
  }
  return candidates
}
