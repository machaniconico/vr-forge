import { expect, it } from 'vitest'
import { HEADSETS } from '../headsets'
import { buildProjectScaffold, type ScaffoldId } from '../scaffolds'

const expected: Record<ScaffoldId, string[]> = {
  'unity-openxr': ['Packages/manifest.json', 'Assets/VRForge/RigSetup.cs', 'Assets/VRForge/QuestBuildConfig.cs', 'Assets/Plugins/Android/AndroidManifest.xml'],
  'unreal-openxr': ['Config/DefaultEngine.ini', 'Config/DefaultInput.ini', 'Scripts/vr_audit_editor.py'],
  'godot-openxr': ['project.godot', 'scenes/main_xr.tscn', 'scripts/xr_rig.gd'],
  'webxr-three': ['package.json', 'index.html', 'vite.config.ts', 'src/main.ts', 'aframe.html'],
}
it.each(Object.keys(expected) as ScaffoldId[])('builds a safe %s project for the selected headset', id => {
  const result = buildProjectScaffold({ id, projectName: '../../Demo VR', headset: HEADSETS[0], refreshRate: 120 })
  expect(result.name).toBe('Demo_VR')
  const paths = result.files.map(f => f.relativePath)
  expect(paths).toEqual(expect.arrayContaining([...expected[id], 'README.md']))
  expect(new Set(paths).size).toBe(paths.length)
  for (const { relativePath, content } of result.files) {
    expect(relativePath).not.toMatch(/(^\/|\.\.|:|\\|\/\/)/)
    expect(content.trim()).toBeTruthy()
    if (relativePath.endsWith('.json')) expect(JSON.parse(content)).toBeTruthy()
  }
  expect(result.guide).toContain('Quest 3')
  expect(result.guide).not.toContain('Quest 3 · Quest')
  expect(result.guide).toContain('2064 × 2208 · 120 Hz · FOV 104° × 96°')
  expect(result.files.some(f => f.relativePath !== 'README.md' && f.content.includes('120'))).toBe(true)
  const pc = buildProjectScaffold({ id, projectName: 'PC', headset: HEADSETS[2] })
  expect(pc.profile).toContain('PCVR')
  expect(pc.profile).toContain('1440 × 1600')
})
it('configures the Unity Android entry point to match the exported launcher in the manifest', () => {
  const { files } = buildProjectScaffold({ id: 'unity-openxr', projectName: 'VR', headset: HEADSETS[0] })
  const config = files.find(file => file.relativePath === 'Assets/VRForge/QuestBuildConfig.cs')?.content
  expect(config).toMatch(/#if UNITY_2023_1_OR_NEWER\n\s*PlayerSettings\.Android\.applicationEntry = AndroidApplicationEntry\.Activity;\n#endif/)
  const manifest = files.find(file => file.relativePath === 'Assets/Plugins/Android/AndroidManifest.xml')?.content
  expect(manifest).toContain('<activity android:name="com.unity3d.player.UnityPlayerActivity" android:exported="true">')
  expect(manifest).toContain('<action android:name="android.intent.action.MAIN"')
  expect(manifest).toContain('<category android:name="android.intent.category.LAUNCHER"')
  expect(manifest).toContain('com.oculus.intent.category.VR')
  const readme = files.find(file => file.relativePath === 'README.md')?.content
  expect(readme).toContain('Application Entry Point を `Activity` のみに設定')
  expect(readme).toContain('`UnityPlayerActivity`')
})
it.each(['', '..', '/root', 'NUL', 'COM1', '１test', 'a\\b:c', '日本語', 'x'.repeat(100)])('sanitizes %s', projectName => {
  const { name } = buildProjectScaffold({ id: 'unity-openxr', projectName, headset: HEADSETS[0] })
  expect(name).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,50}$/)
  expect(name).not.toMatch(/^(NUL|COM1)$/i)
})
