import { expect, it } from 'vitest'
import type { ProjectAuditReport } from '@/lib/tauriBridge'
import { buildUnifiedDiff, suggestProjectPatches } from '../projectPatch'

const report: ProjectAuditReport = {
  projectName: 'Demo', engines: ['Unity', 'Godot', 'Unreal'], filesScanned: 3, skippedEntries: 0, limit: null,
  unityPackages: {}, unitySettings: {}, unrealSettings: {}, godotSettings: {},
  blendFiles: 0, textureCount: 0, largeTextureCount: 0, largeTextures: [],
}
const [unreal, godot, unity] = suggestProjectPatches(report)

it.each([
  ['', 'a\n', '@@ -0,0 +1,1 @@\n+a\n'],
  ['a\n', '', '@@ -1,1 +0,0 @@\n-a\n'],
  ['a\nb\nc\n', 'a\nB\nc\n', '@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n'],
  ['a', 'a\n', '@@ -1,1 +1,1 @@\n-a\n\\ No newline at end of file\n+a\n'],
  ['a\r\n', 'a', '@@ -1,1 +1,1 @@\n-a\r\n+a\n\\ No newline at end of file\n'],
])('renders unified diff from %j to %j', (before, after, body) => {
  expect(buildUnifiedDiff(before, after, 'file')).toBe('--- a/file\n+++ b/file\n' + body)
})
it('omits identical files', () => expect(buildUnifiedDiff('a', 'a', 'x')).toBe(''))
it('updates only renderer settings and preserves unrelated keys and comments', () => {
  const input = '[Other]\nvr.InstancedStereo=False\n[/Script/Engine.RendererSettings]\nvr.InstancedStereo = False ; old\n[Input]'
  const result = unreal.transform(input)
  expect(result).toBe(input.replace('False ; old\n', 'True ; old\nr.ForwardShading=True\n'))
  expect(unreal.transform(result)).toBe(result)
  expect(unreal.transform(null)).toContain('vr.InstancedStereo=True')
})
it('preserves BOM and CRLF in Godot and creates an absent section', () => {
  const result = godot.transform('\uFEFF[xr]\r\nopenxr/enabled=false\r\n[rendering]')
  expect(result).toBe('\uFEFF[xr]\r\nopenxr/enabled=true\r\nshaders/enabled=true\r\n[rendering]')
  expect(godot.transform(result)).toBe(result)
  expect(godot.transform('config_version=5')).toContain('\n[xr]\nopenxr/enabled=true')
  expect(() => godot.transform(null)).toThrow()
})
it('adds a single Unity feature, preserves comments and refuses malformed manifests', () => {
  const original = '<manifest><!-- android.hardware.vr.headtracking --><application/></manifest>'
  const result = unity.transform(original)
  expect(result).toContain('xmlns:android=')
  expect(result).toContain('<uses-feature android:name="android.hardware.vr.headtracking"')
  expect(result).toContain('<!-- android.hardware.vr.headtracking -->')
  expect(unity.transform(result)).toBe(result)
  expect(() => unity.transform('not XML')).toThrow()
  expect(() => unity.transform('<other><manifest /></other>')).toThrow()
})
it('requires Unity to create a Custom Main Manifest before patching', () => {
  expect(() => unity.transform(null)).toThrow('Publishing Settings で Custom Main Manifest を有効')
})
it('inserts only the feature in an existing GameActivity manifest', () => {
  const original = [
    '\uFEFF<?xml version="1.0" encoding="utf-8"?>',
    '<?example <manifest> ?>',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
    '    <application>',
    '        <activity android:name="com.unity3d.player.UnityPlayerGameActivity" android:exported="true" />',
    '    </application>',
    '</manifest>',
    '',
  ]
  const result = unity.transform(original.join('\r\n'))
  const feature = '    <uses-feature android:name="android.hardware.vr.headtracking" android:version="1" android:required="true" />'
  expect(result).toBe([...original.slice(0, 3), feature, ...original.slice(3)].join('\r\n'))
  expect(unity.transform(result)).toBe(result)
})
it('skips compliant and unrelated projects', () => {
  expect(suggestProjectPatches({ ...report, engines: ['Blender'] })).toEqual([])
  expect(suggestProjectPatches({ ...report, unitySettings: { 'android.hardware.vr.headtracking': 'false' },
    godotSettings: { 'xr/openxr/enabled': 'true', 'xr/shaders/enabled': 'true' },
    unrealSettings: { 'vr.InstancedStereo': 'True', 'r.ForwardShading': '1' } })).toEqual([])
})
