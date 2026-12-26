import { describe, expect, it } from 'vitest'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import {
  UDON_PRESETS, evaluateUdonDiagnostics, generateUdonSharpBundle, normalizeUdonInput, type UdonSharpInput,
} from '../vrchatUdonSharp'

const [mirror, pad, pickup, lock, board, bgm] = UDON_PRESETS
const script = (input: UdonSharpInput) => generateUdonSharpBundle(input).files[0].content

describe('UdonSharp world gimmicks', () => {
  it('covers all templates', () => {
    expect(UDON_PRESETS.map(p => p.template)).toEqual([
      'mirror-toggle', 'teleport-pad', 'synced-pickup', 'master-lock', 'join-board', 'bgm-toggle',
    ])
  })

  it.each(UDON_PRESETS)('packages $template with matching deploy paths and GUIDs', input => {
    const { files, stem, className, diagnostics } = generateUdonSharpBundle(input)
    expect(files.map(f => f.filename)).toEqual([
      className + '.cs', stem + '_UdonSetupEditor.cs', stem + '_UdonGuide.md', stem + '_UdonConfig.json',
    ])
    const [runtime, editor, guide, json] = files.map(f => f.content)
    expect(runtime).toContain('public class ' + className + ' : UdonSharpBehaviour')
    expect(runtime).toContain('Utilities.IsValid')
    expect(editor).toMatch(/^#if UNITY_EDITOR[\s\S]*#endif\s*$/)
    expect(editor).not.toContain('UdonSharpBehaviour')
    expect(editor).toContain('Undo.RegisterCreatedObjectUndo')
    expect(editor).toContain('BoxCollider')
    const debugLog = editor.split('\n').find(line => line.includes('Debug.Log'))
    for (const instructions of [debugLog, guide]) {
      expect(instructions).toContain('UdonSharpProgramAsset を作成')
      expect(instructions).toContain(`Source Script に ${className}.cs を割り当て`)
      expect(instructions).toContain('Udon Behaviour の Program Source')
    }
    for (const text of [editor, guide]) expect(text).toContain('VRForge/UdonSharp/Create ' + className)
    for (const text of ['Quest', 'Inspector', 'Sync mode', '動作確認']) expect(guide).toContain(text)
    expect(JSON.parse(json)).toEqual({ input: normalizeUdonInput(input), diagnostics })
    const rootFolder = 'Assets/VRForge/UdonSharp/' + stem
    const entries = files.map(({ filename, content }) => ({ relativePath: filename, content }))
    const { manifest } = buildUnityPackage(entries.map(unityEntry), { rootFolder })
    expect(manifest.map(m => m.assetPath)).toEqual(files.map((f, i) =>
      rootFolder + (i === 1 ? '/Editor/' : '/') + f.filename))
    const deploy = buildUnityDeployFiles(entries, rootFolder)
    expect(deploy).toHaveLength(8)
    for (const { assetPath, guid } of manifest) {
      const meta = deploy.find(f => f.relativePath === assetPath + '.meta')
      expect(new TextDecoder().decode(meta?.bytes)).toContain(guid)
    }
  })

  it.each(['日本語', '123 test', 'class', 'lock', 'namespace', 'this', 'public', 'UdonSetupEditor', 'x_Import', ''])(
    'uses a deterministic runtime-safe identifier for %s', gimmickName => {
      const input = { ...mirror, gimmickName }
      const { className } = generateUdonSharpBundle(input)
      expect(className).toMatch(/^[A-Za-z_][A-Za-z_0-9]*$/)
      expect(className).not.toBe(gimmickName)
      expect(generateUdonSharpBundle(input).className).toBe(className)
      const relativePath = className + '.cs'
      expect(unityEntry({ relativePath, content: '' }).relativePath).toBe(relativePath)
    })

  it('escapes text and trims only surrounding whitelist whitespace', () => {
    const value = 'a");\\b\r\n\t\0\u0085\u2028\u2029c'
    const escaped = String.raw`"a\");\\b\r\n\t\u0000\u0085\u2028\u2029c"`
    const input = { ...lock, interactionText: value, allowedDisplayNames: [' ', ' ' + value + ' ', '', ' Alice '] }
    expect(normalizeUdonInput(input).allowedDisplayNames).toEqual([value, 'Alice'])
    expect(script(input)).toContain('InteractionText = ' + escaped)
    expect(script(input)).toContain('{ ' + escaped + ', "Alice" }')
    expect(script({ ...board, message: value })).toContain('string result = ' + escaped)
  })

  it.each(UDON_PRESETS)('uses effective sync for $template in both modes', preset => {
    for (const syncMode of ['none', 'manual'] as const) {
      const input = { ...preset, syncMode }
      const manual = preset === pickup || preset === lock || (syncMode === 'manual' && (preset === mirror || preset === bgm))
      const d = evaluateUdonDiagnostics(input)
      expect(d.questCompatible).toBe(true)
      expect(d.syncMode).toBe(manual ? 'manual' : 'none')
      expect(d.estimatedSyncBytes).toBe(manual ? preset === pickup ? 28 : preset === lock ? 1 : preset === bgm ? 5 : 4 : 0)
      if (d.syncMode !== syncMode) expect(d.warnings.length).toBeGreaterThan(0)
      const cs = script(input)
      expect(cs).toContain('UdonBehaviourSyncMode(BehaviourSyncMode.' + (manual ? 'Manual' : 'None') + ')')
      for (const token of ['[UdonSynced]', 'Networking.SetOwner', 'RequestSerialization()', 'OnDeserialization()'])
        expect(cs.includes(token)).toBe(manual)
    }
  })

  it('generates template-specific interactions and warnings', () => {
    expect(script(mirror)).toContain('% 3')
    expect(evaluateUdonDiagnostics(mirror).warnings.join()).toContain('High')
    const low = { ...mirror, highQuality: false, defaultOn: true }
    expect(script(low)).toContain('state = 1')
    expect(script(low)).toContain('% 2')
    expect(script(low)).not.toContain('mirrorHigh')
    expect(evaluateUdonDiagnostics(low).warnings).toEqual([])
    expect(script(pad)).toContain('Time.time < nextUse')
    expect(script(pad)).toContain('AlignPlayerWithSpawnPoint')
    expect(script(pad)).toContain('cue.Play()')
    expect(script(pickup)).toMatch(/Interact\(\)\s*\{[^}]*if \(Utilities\.IsValid\(pickup\) && pickup\.IsHeld\) return;[^}]*SendCustomNetworkEvent/)
    expect(script(pickup)).toContain('SendCustomNetworkEvent(NetworkEventTarget.Owner, nameof(ResetPickup))')
    expect(script(pickup)).toContain('initialPosition = transform.localPosition')
    expect(script(pickup)).toContain('transform.localRotation = initialRotation')
    expect(script(lock)).toContain('Networking.IsMaster')
    expect(script(lock)).toContain('targetDoor.SetActive(locked)')
    expect(evaluateUdonDiagnostics(lock).warnings.join()).toContain('交代')
    for (const token of ['OnPlayerJoined', 'OnPlayerLeft', '% lines.Length', 'UnityEngine.UI.Text', 'chime.Play()'])
      expect(script(board)).toContain(token)
    expect(generateUdonSharpBundle(board).files[1].content).toContain('target.transform.localScale = new Vector3(0.01f, 0.01f, 0.01f);')
    expect(script(bgm)).toContain('bgm.mute = muted')
    expect(script(bgm)).toContain('Mathf.Clamp01(volume + 0.1f)')
  })

  it.each([[-1, 0, 3, 0], [99, 60, 30, 1], [NaN, 2, 10, 0.5]])('bounds numeric input %s', (n, cooldownSeconds, maxLines, volume) => {
    const input = { ...mirror, cooldownSeconds: n, maxLines: n, volume: n, volumeStep: n }
    expect(normalizeUdonInput(input)).toMatchObject({ cooldownSeconds, maxLines, volume })
    expect(script({ ...input, template: 'join-board' })).toContain('new string[' + maxLines + ']')
    expect(script({ ...input, template: 'teleport-pad' })).toContain('Time.time + ' + cooldownSeconds + 'f')
    expect(script({ ...input, template: 'bgm-toggle' })).not.toContain('NaN')
  })
})
