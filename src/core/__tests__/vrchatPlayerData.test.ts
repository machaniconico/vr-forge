import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatAssetStudioPanel } from '../../features/studio/VrchatAssetStudioPanel'
import { useAppStore } from '../../store/useAppStore'
import {
  evaluatePlayerData as evaluate, generatePlayerDataBundle as generate, PLAYER_DATA_LIMIT_BYTES,
  PLAYER_DATA_PRESETS, PLAYER_DATA_TYPES, PLAYER_DATA_WARN_RATIO,
  type PlayerDataField, type PlayerDataSpec, type PlayerDataValueType,
} from '../vrchatPlayerData'

const schemaVersionKey = '__vrforge_schema_version'
const schemaVersionBytes = schemaVersionKey.length + 4 + 4 // ASCII key, Int32 value, Int overhead

function custom(fields: PlayerDataField[], overrides: Partial<PlayerDataSpec> = {}): PlayerDataSpec {
  return { ...structuredClone(PLAYER_DATA_PRESETS[0]), fields, ...overrides }
}

function fieldOf(type: PlayerDataValueType, overrides: Partial<PlayerDataField> = {}): PlayerDataField {
  const defaults: Record<PlayerDataValueType, string> = {
    Bool: 'false', Int: '0', Float: '0.5', String: 'text', Vector3: '1,2,3', Quaternion: '0,0,0,1',
    DataDictionary: '{"enabled":true}',
  }
  return {
    id: type.toLowerCase(), key: 'test.' + type, type, defaultValue: defaults[type],
    maxStringBytes: type === 'String' || type === 'DataDictionary' ? 256 : 0,
    description: type + ' のテスト', syncViaPlayerObject: false, ...overrides,
  }
}

function renderStudio(draft: PlayerDataSpec) {
  const initial = useAppStore.getInitialState()
  const previous = initial.studio
  const original = { ...previous }
  try {
    initial.studio = { ...previous, tab: 9, vrchatAssetMode: 12, playerDataDraft: draft }
    return renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
  } finally {
    initial.studio = original
  }
}

describe('PlayerData presets and generated bundles', () => {
  it('evaluates all four presets and emits UdonSharp, Editor setup, JSON and a guide', () => {
    expect(PLAYER_DATA_PRESETS.map(spec => spec.worldName)).toEqual([
      'RPG セーブデータ', '音ゲー・スコアボード', 'ワールド設定・言語・音量', 'イベントスタンプラリー',
    ])
    expect(PLAYER_DATA_LIMIT_BYTES).toBe(102400)
    expect(PLAYER_DATA_WARN_RATIO).toBe(0.75)
    for (const spec of PLAYER_DATA_PRESETS) {
      const report = evaluate(spec)
      expect(report.errors).toEqual([])
      expect(report.questCompatible).toBe(true)
      expect(report.fieldCount).toBe(spec.fields.length)
      expect(report.totalBytes).toBe(report.fieldUsages.reduce((sum, item) => sum + item.estimatedBytes, schemaVersionBytes))
      expect(report.remainingBytes).toBe(PLAYER_DATA_LIMIT_BYTES - report.totalBytes)
      const files = generate(spec)
      expect(files.map(file => file.filename)).toEqual([
        'VRForgePlayerDataStore.cs', 'Editor/VRForgePlayerDataSetup.cs', 'playerdata-schema.json', 'README.md',
      ])
      const [store, setup, schema, readme] = files
      expect(store.content).toContain('public class VRForgePlayerDataStore : UdonSharpBehaviour')
      expect(store.content).toContain('public override void OnPlayerRestored(VRCPlayerApi player)')
      expect(store.content).toContain('public void OnSchemaMigrated(int previousVersion, int nextVersion)')
      expect(store.content).toContain('public void SaveLocal()')
      for (const item of spec.fields) {
        if (item.type === 'DataDictionary') {
          expect(store.content).toContain('PlayerData.TryGetString')
          expect(store.content).toContain('VRCJson.TrySerializeToJson')
          expect(store.content).toContain('VRCJson.TryDeserializeFromJson')
        } else {
          expect(store.content).toContain(`PlayerData.TryGet${item.type}`)
          expect(store.content).toContain(`PlayerData.Set${item.type}`)
        }
      }
      expect(setup.content).toContain('[MenuItem("Tools/VR Forge/PlayerData Setup")]')
      expect(setup.content).toContain('Undo.AddComponent<VRForgePlayerDataStore>(root)')
      const parsed = JSON.parse(schema.content)
      expect(parsed).toMatchObject({
        worldName: spec.worldName, schemaVersion: spec.schemaVersion,
        playerDataLimitBytes: PLAYER_DATA_LIMIT_BYTES, estimatedBytes: report.totalBytes,
        questCompatible: true,
      })
      expect(parsed.fields).toHaveLength(spec.fields.length)
      expect(readme.content).toContain('UdonSharpProgramAsset')
      expect(readme.content).toContain('Source Script に VRForgePlayerDataStore.cs')
      expect(readme.content).toContain('Program Source')
      expect(readme.content).toContain('100 KiB')
      expect(readme.content).toContain('OnPlayerRestored')
      expect(readme.content).toContain('Quest')
    }
    expect(generate(PLAYER_DATA_PRESETS[0])[0].content).toContain('VRCPlayerObject 連携')
  })

  it('keeps the optional PlayerObject template separate from the data store', () => {
    const spec = custom([fieldOf('Bool')], { usePlayerObject: true })
    const setup = generate(spec)[1].content
    expect(setup).not.toContain('AddComponent<VRCPlayerObject>(root)')
    expect(setup).not.toContain('AddComponent<VRCEnablePersistence>(root)')
    expect(setup).toContain('var playerObjectTemplate = new GameObject("VRForge_PlayerObjectTemplate")')
    expect(setup).toContain('Undo.RegisterCreatedObjectUndo(playerObjectTemplate,')
    expect(setup).toContain('Undo.AddComponent<VRCPlayerObject>(playerObjectTemplate)')
    expect(setup).toContain('Undo.AddComponent<VRCEnablePersistence>(playerObjectTemplate)')
    const disabled = generate({ ...spec, usePlayerObject: false })[1].content
    expect(disabled).not.toContain('VRForge_PlayerObjectTemplate')
    expect(disabled).not.toContain('VRCPlayerObject')
    expect(disabled).not.toContain('VRCEnablePersistence')
  })

  it('ignores invalid maxStringBytes for fixed-size types', () => {
    const types = ['Bool', 'Int', 'Float', 'Vector3', 'Quaternion'] as const
    const spec = custom(types.map(type => fieldOf(type, { maxStringBytes: -1 })))
    expect(evaluate(spec).errors).toEqual([])
    expect(() => generate(spec)).not.toThrow()
  })

  it('validates maxStringBytes for strings and dictionaries', () => {
    for (const type of ['String', 'DataDictionary'] as const) {
      const spec = custom([fieldOf(type, { maxStringBytes: PLAYER_DATA_LIMIT_BYTES + 1 })])
      expect(evaluate(spec).errors.join()).toContain('maxStringBytes')
    }
  })

  it('generates type-safe accessors and literals for every supported type', () => {
    const spec = custom(PLAYER_DATA_TYPES.map(type => fieldOf(type)), { usePlayerObject: false })
    const [store, , schema] = generate(spec)
    for (const type of ['Bool', 'Int', 'Float', 'String', 'Vector3', 'Quaternion'] as const) {
      expect(store.content).toContain(`PlayerData.TryGet${type}`)
      expect(store.content).toContain(`PlayerData.Set${type}`)
    }
    for (const token of [
      'private bool value1 = false;', 'private int value2 = 0;', 'private float value3 = 0.5f;',
      'private string value4 = "text";', 'private Vector3 value5 = new Vector3(1f, 2f, 3f);',
      'private Quaternion value6 = new Quaternion(0f, 0f, 0f, 1f);',
      'private DataDictionary value7 = new DataDictionary();',
      'public Vector3 GetField5()', 'public Quaternion GetField6()', 'public DataDictionary GetField7()',
      'SaveDictionary(Key7, value7);',
    ]) expect(store.content).toContain(token)
    expect(JSON.parse(schema.content).fields.map((item: PlayerDataField) => item.type)).toEqual(PLAYER_DATA_TYPES)
  })

  it('protects each unreadable dictionary independently during automatic and manual saves', () => {
    const [{ content }] = generate(custom([
      fieldOf('DataDictionary'), fieldOf('Int'), fieldOf('DataDictionary', { id: 'other', key: 'other' }),
    ], { autoSaveOnChange: true }))
    const code = content.replace(/\s+/g, ' ')
    expect(code).toContain('private bool TryDeserializeDictionary(string json, out DataDictionary result)')
    expect(code).toContain('if (VRCJson.TryDeserializeFromJson(json, out token) && token.TokenType == TokenType.DataDictionary) { result = token.DataDictionary; return true; } result = new DataDictionary(); return false;')
    for (const i of [1, 3]) {
      expect(code).toContain(`private bool preserveRaw${i} = false;`)
      expect(code).toContain(`if (PlayerData.TryGetString(player, Key${i}, out json${i})) { if (!TryDeserializeDictionary(json${i}, out value${i})) { preserveRaw${i} = true; Debug.LogWarning(`)
      expect(code).toContain(`if (!preserveRaw${i}) SaveDictionary(Key${i}, value${i});`)
      expect(code).toContain(`preserveRaw${i} = PlayerData.HasKey(player, Key${i}); if (!preserveRaw${i}) needsSave = true;`)
    }
    expect(code.match(/SaveDictionary\(Key/g)).toHaveLength(2)
    expect(code).not.toContain('PlayerData.SetString(Key')
    expect(code).toContain('if (!preserveRaw2) PlayerData.SetInt(Key2, value2);')
  })

  it('migrates only older versions and blocks all writes for newer schemas', () => {
    const [{ content }] = generate(custom([fieldOf('Int')], { schemaVersion: 2, autoSaveOnChange: true }))
    const restore = content.slice(content.indexOf('public override void OnPlayerRestored'), content.indexOf('public void OnSchemaMigrated')).replace(/\s+/g, ' ')
    expect(restore).toContain('bool needsSave = false;')
    expect(restore).toContain('PlayerData.TryGetInt(player, SchemaVersionKey, out savedVersion)')
    expect(restore).toContain('if (savedVersion < SchemaVersion) { OnSchemaMigrated(savedVersion, SchemaVersion); PlayerData.SetInt(SchemaVersionKey, SchemaVersion); needsSave = true; }')
    expect(restore).toMatch(/else if \(savedVersion > SchemaVersion\) { hasNewerSchema = true; Debug\.LogWarning\("保存済みスキーマ版が新しいため上書きをスキップ[^"]*", this\); }/)
    expect(restore).toContain('unreadableSchema = PlayerData.HasKey(player, SchemaVersionKey); missingSchema = !unreadableSchema; needsSave = missingSchema;')
    expect(restore.match(/OnSchemaMigrated\(/g)).toHaveLength(1)
    expect(restore.match(/PlayerData\.Set/g)).toHaveLength(1)
    expect(restore.match(/SaveLocal\(\)/g)).toHaveLength(1)
    expect(restore).toContain('if (AutoSaveOnChange && needsSave && !hasNewerSchema && !unreadableSchema) SaveLocal();')
    const save = content.slice(content.indexOf('public void SaveLocal()'), content.indexOf('public int GetField1'))
    expect(save.slice(0, save.indexOf('PlayerData.Set'))).toContain('if (hasNewerSchema || unreadableSchema) return;')
    expect(save).toMatch(/if \(missingSchema\)\s*{\s*PlayerData\.SetInt\(SchemaVersionKey, SchemaVersion\);/)
  })

  it('warns and preserves saved dictionaries when JSON serialization fails', () => {
    const [store] = generate(custom([
      fieldOf('DataDictionary'),
      fieldOf('Int'),
    ]))
    expect(store.content).toMatch(/SaveDictionary\(Key1, value1\);\s*if \(!preserveRaw2\) PlayerData\.SetInt\(Key2, value2\);/)
    expect(store.content).toMatch(
      /if \(VRCJson\.TrySerializeToJson\(dictionary, JsonExportType\.Minify, out token\) && token\.TokenType == TokenType\.String\)\s*{\s*PlayerData\.SetString\(key, token\.String\);\s*}\s*else\s*{\s*Debug\.LogWarning\([^\n]+\);\s*}\s*}/,
    )
    expect(store.content.match(/PlayerData\.SetString\(/g)).toHaveLength(1)
  })
})

describe('PlayerData diagnostics', () => {
  it('detects empty, duplicate and malformed keys', () => {
    const report = evaluate(custom([
      fieldOf('String', { id: 'a', key: '', defaultValue: '' }),
      fieldOf('Int', { id: 'b', key: 'same.key' }),
      fieldOf('Float', { id: 'c', key: 'same.key' }),
      fieldOf('Bool', { id: 'd', key: 'bad key/日本語' }),
    ]))
    expect(report.status).toBe('error')
    expect(report.errors.join('\n')).toContain('キーを入力')
    expect(report.errors.join('\n')).toContain('重複')
    expect(report.errors.join('\n')).toContain('ASCII')
    expect(() => generate(custom([fieldOf('String', { key: '' })]))).toThrow(RangeError)
  })

  it('detects the 100 KiB per-player limit and warns above 75 percent', () => {
    const over = custom([fieldOf('String', { defaultValue: '', maxStringBytes: PLAYER_DATA_LIMIT_BYTES })])
    const overReport = evaluate(over)
    expect(overReport.totalBytes).toBeGreaterThan(PLAYER_DATA_LIMIT_BYTES)
    expect(overReport.status).toBe('error')
    expect(overReport.questCompatible).toBe(false)
    expect(overReport.errors.join()).toContain('100 KiB')
    expect(() => generate(over)).toThrow('上限')

    const warning = custom([fieldOf('String', { defaultValue: '', maxStringBytes: 80000 })])
    const warningReport = evaluate(warning)
    expect(warningReport.status).toBe('warn')
    expect(warningReport.usagePercent).toBeGreaterThan(75)
    expect(warningReport.errors).toEqual([])
    expect(warningReport.warnings.join()).toContain('75%')
  })

  it('counts the reserved schema Int entry toward the 100 KiB limit', () => {
    const key = 'data'
    const maxStringBytes = PLAYER_DATA_LIMIT_BYTES - key.length - 8 - schemaVersionBytes
    const atLimit = custom([fieldOf('String', { key, maxStringBytes })])
    expect(evaluate(atLimit)).toMatchObject({
      totalBytes: PLAYER_DATA_LIMIT_BYTES, remainingBytes: 0, status: 'warn', errors: [],
    })

    const over = custom([fieldOf('String', { key, maxStringBytes: maxStringBytes + 1 })])
    const report = evaluate(over)
    expect(report.fieldUsages[0].estimatedBytes).toBeLessThan(PLAYER_DATA_LIMIT_BYTES)
    expect(report).toMatchObject({ totalBytes: PLAYER_DATA_LIMIT_BYTES + 1, remainingBytes: -1, status: 'error' })
    expect(() => generate(over)).toThrow('100 KiB')
  })

  it('rejects schema versions above Int32 max and accepts the maximum', () => {
    const max = custom([fieldOf('Int')], { schemaVersion: 2147483647 })
    expect(evaluate(max).errors).toEqual([])
    expect(generate(max)[0].content).toContain('private const int SchemaVersion = 2147483647;')

    const over = { ...max, schemaVersion: 2147483648 }
    expect(evaluate(over).errors.join()).toContain('schemaVersion')
    expect(() => generate(over)).toThrow('schemaVersion')
  })

  it.each([schemaVersionKey, `  ${schemaVersionKey.toUpperCase()}  `])('rejects the reserved key %j', key => {
    const spec = custom([fieldOf('Int', { key })])
    expect(evaluate(spec).errors.join()).toContain('予約キー')
    expect(() => generate(spec)).toThrow('予約キー')
  })

  it('validates default values, string capacity, schema version and world name', () => {
    const invalid = custom([
      fieldOf('Bool', { defaultValue: 'yes' }),
      fieldOf('Int', { defaultValue: '1.5' }),
      fieldOf('Float', { defaultValue: 'NaN' }),
      fieldOf('Vector3', { defaultValue: '1,2' }),
      fieldOf('Quaternion', { defaultValue: '0,0,0,Infinity' }),
      fieldOf('DataDictionary', { defaultValue: '[1,2]' }),
      fieldOf('String', { defaultValue: 'あ', maxStringBytes: 1 }),
    ], { worldName: ' ', schemaVersion: 0 })
    const report = evaluate(invalid)
    for (const token of ['worldName', 'schemaVersion', 'true または false', '32 bit 整数', '有限数', 'JSON オブジェクト', 'maxStringBytes'])
      expect(report.errors.join('\n')).toContain(token)
  })

  it('warns about excessive dictionaries and PlayerObject synchronization', () => {
    const report = evaluate(custom(Array.from({ length: 5 }, (_, i) => fieldOf('DataDictionary', {
      id: 'dict' + i, key: 'dict.' + i, maxStringBytes: 64,
    })), { usePlayerObject: true }))
    expect(report.status).toBe('warn')
    expect(report.warnings.join()).toContain('DataDictionary が 5 件')
    expect(report.warnings.join()).toContain('VRCPlayerObject')
    expect(report.notes.join()).toContain('Quest')
  })

  it('does not throw while evaluating malformed input', () => {
    expect(() => evaluate(null as unknown as PlayerDataSpec)).not.toThrow()
    expect(evaluate(null as unknown as PlayerDataSpec).status).toBe('error')
    const sparse = new Array(2) as PlayerDataField[]
    sparse[0] = fieldOf('Bool')
    expect(() => evaluate(custom(sparse))).not.toThrow()
    expect(evaluate(custom(sparse)).errors.join()).toContain('無効')
  })
})

describe('C# escaping and Studio SSR', () => {
  it('counts and preserves full-width spaces in String defaults', () => {
    const defaultValue = '　猫　'
    const invalid = custom([fieldOf('String', { defaultValue, maxStringBytes: 8 })])
    expect(evaluate(invalid).errors.join()).toContain('初期値 (9 B) が maxStringBytes (8 B)')
    expect(() => generate(invalid)).toThrow('maxStringBytes')

    const valid = custom([fieldOf('String', { defaultValue, maxStringBytes: 9 })])
    const [store, , schema] = generate(valid)
    expect(store.content).toContain(`private string value1 = "${defaultValue}";`)
    expect(store.content).toContain(`else\n        {\n            value1 = "${defaultValue}";`)
    expect(JSON.parse(schema.content).fields[0].defaultValue).toBe(defaultValue)
  })

  it('escapes C# string literals and preserves the original JSON values', () => {
    const original = 'セーブ"\\\n\u2028\u2029\u0085終'
    const spec = custom([fieldOf('String', { defaultValue: original, maxStringBytes: 128 })], {
      worldName: '猫"\\\u2028夏',
    })
    const [store, setup, schema] = generate(spec)
    expect(store.content).toContain('セーブ\\"\\\\\\n\\u2028\\u2029\\u0085終')
    expect(store.content).not.toMatch(/[\u0085\u2028\u2029]/)
    expect(setup.content).toContain('猫\\"\\\\\\u2028夏')
    expect(JSON.parse(schema.content).fields[0].defaultValue).toBe(original)
  })

  it('renders mode 12, diagnostics, meter and export controls without a browser', () => {
    const html = renderStudio(PLAYER_DATA_PRESETS[0])
    expect(html).toMatch(/<button[^>]+aria-pressed="true"[^>]*>Udon PlayerData<\/button>/)
    for (const token of [
      'Udon PlayerData（永続化）', 'RPG セーブデータ', 'フィールド（5）', '100 KiB / プレイヤー',
      'role="meter"', 'OnPlayerRestored', '.unitypackage 保存', 'ZIP 保存', 'VRForgePlayerDataStore.cs',
      'Editor/VRForgePlayerDataSetup.cs', 'playerdata-schema.json', 'VRCPlayerObject',
    ]) expect(html).toContain(token)
    expect(html).toContain('class="primary"')
  })

  it('hides generated files and disables actions when the draft is invalid', () => {
    const html = renderStudio(custom([fieldOf('String', { key: '' })]))
    expect(html).toContain('設定エラー')
    expect(html).toContain('設定を修正するとプレビューを表示します。')
    expect(html).not.toContain('<pre')
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*?\.unitypackage 保存/)
  })
})
