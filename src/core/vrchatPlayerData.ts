import { quoteCSharp as quote } from './csharp'
import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'

export type PlayerDataValueType = 'Bool' | 'Int' | 'Float' | 'String' | 'Vector3' | 'Quaternion' | 'DataDictionary'

export interface PlayerDataField {
  id: string
  key: string
  type: PlayerDataValueType
  defaultValue: string
  maxStringBytes: number
  description: string
  syncViaPlayerObject: boolean
}

export interface PlayerDataSpec {
  worldName: string
  schemaVersion: number
  usePlayerObject: boolean
  autoSaveOnChange: boolean
  fields: PlayerDataField[]
}

export interface PlayerDataFieldUsage {
  id: string
  key: string
  type: PlayerDataValueType
  keyBytes: number
  valueBytes: number
  overheadBytes: number
  estimatedBytes: number
}

export interface PlayerDataEvaluationReport {
  fieldCount: number
  fieldUsages: PlayerDataFieldUsage[]
  totalBytes: number
  limitBytes: number
  remainingBytes: number
  usagePercent: number
  status: 'ok' | 'warn' | 'error'
  questCompatible: boolean
  errors: string[]
  warnings: string[]
  notes: string[]
}

export const PLAYER_DATA_LIMIT_BYTES = 100 * 1024
export const PLAYER_DATA_WARN_RATIO = 0.75
export const PLAYER_DATA_TYPES: readonly PlayerDataValueType[] = [
  'Bool', 'Int', 'Float', 'String', 'Vector3', 'Quaternion', 'DataDictionary',
]

const keyPattern = /^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/
const schemaVersionKey = '__vrforge_schema_version'
const int32Max = 2147483647
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const bytes = (value: string) => new TextEncoder().encode(value).byteLength
const csharpBool = (value: boolean) => value ? 'true' : 'false'

function field(id: string, key: string, type: PlayerDataValueType, defaultValue: string,
  description: string, maxStringBytes = 0, syncViaPlayerObject = false): PlayerDataField {
  return { id, key, type, defaultValue, maxStringBytes, description, syncViaPlayerObject }
}

export const PLAYER_DATA_PRESETS: PlayerDataSpec[] = [
  {
    worldName: 'RPG セーブデータ', schemaVersion: 1, usePlayerObject: true, autoSaveOnChange: true,
    fields: [
      field('level', 'rpg.level', 'Int', '1', 'プレイヤーレベル'),
      field('experience', 'rpg.experience', 'Int', '0', '累計経験値'),
      field('health', 'rpg.health', 'Float', '100', '体力'),
      field('spawn', 'rpg.spawn', 'Vector3', '0,0,0', '最後に保存した respawn 位置', 0, true),
      field('inventory', 'rpg.inventory', 'DataDictionary', '{"potion":2}', '所持品と個数（JSON 文字列として保存）', 2048),
    ],
  },
  {
    worldName: '音ゲー・スコアボード', schemaVersion: 1, usePlayerObject: false, autoSaveOnChange: true,
    fields: [
      field('highScore', 'rhythm.highScore', 'Int', '0', '楽曲別ではなくワールド全体の最高スコア'),
      field('bestCombo', 'rhythm.bestCombo', 'Int', '0', '最大コンボ数'),
      field('fullCombo', 'rhythm.fullCombo', 'Bool', 'false', 'フルコンボ達成フラグ'),
      field('lastGrade', 'rhythm.lastGrade', 'String', '', '最後に獲得したランク', 8),
    ],
  },
  {
    worldName: 'ワールド設定・言語・音量', schemaVersion: 1, usePlayerObject: false, autoSaveOnChange: true,
    fields: [
      field('language', 'settings.language', 'String', 'ja', '表示言語', 16),
      field('volume', 'settings.volume', 'Float', '0.8', 'マスター音量（0 から 1）'),
      field('subtitles', 'settings.subtitles', 'Bool', 'true', '字幕表示'),
      field('quality', 'settings.quality', 'Int', '1', '描画品質プリセット番号'),
    ],
  },
  {
    worldName: 'イベントスタンプラリー', schemaVersion: 1, usePlayerObject: false, autoSaveOnChange: false,
    fields: [
      field('stamps', 'event.stamps', 'DataDictionary', '{"entrance":true}', 'スポット ID と獲得状態（JSON 文字列として保存）', 4096),
      field('visited', 'event.visitedCount', 'Int', '0', '訪問済みスポット数'),
      field('checkpoint', 'event.lastCheckpoint', 'Vector3', '0,0,0', '最終チェックポイント'),
      field('completed', 'event.completed', 'Bool', 'false', 'コンプリート状態'),
    ],
  },
]

function finiteNumber(value: string) {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && Number.isFinite(Math.fround(parsed)) ? parsed : null
}

function vector(value: string, size: number) {
  const parts = value.split(',').map(part => part.trim())
  if (parts.length !== size) return null
  const numbers = parts.map(finiteNumber)
  return numbers.every((part): part is number => part !== null) ? numbers : null
}

function dictionary(value: string) {
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
  } catch {
    return false
  }
}

function validateDefault(fieldName: string, type: PlayerDataValueType, value: string, errors: string[]) {
  if (type === 'Bool' && value !== 'true' && value !== 'false')
    errors.push(`${fieldName} の defaultValue は true または false で指定してください。`)
  if (type === 'Int') {
    const valid = /^[+-]?\d+$/.test(value) && Number.isSafeInteger(Number(value))
      && Number(value) >= -2147483648 && Number(value) <= int32Max
    if (!valid) errors.push(`${fieldName} の defaultValue は 32 bit 整数で指定してください。`)
  }
  if (type === 'Float' && finiteNumber(value) === null)
    errors.push(`${fieldName} の defaultValue は C# float 範囲内の有限数で指定してください。`)
  if ((type === 'Vector3' || type === 'Quaternion') && !vector(value, type === 'Vector3' ? 3 : 4))
    errors.push(`${fieldName} の defaultValue はカンマ区切りの有限数 ${type === 'Vector3' ? 3 : 4} 個で指定してください。`)
  if (type === 'DataDictionary' && !dictionary(value))
    errors.push(`${fieldName} の defaultValue は JSON オブジェクトで指定してください。`)
}

interface Analyzed {
  spec: PlayerDataSpec
  report: PlayerDataEvaluationReport
}

function analyze(input: PlayerDataSpec): Analyzed {
  const errors: string[] = []
  const warnings: string[] = []
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<PlayerDataSpec>
  const worldName = text(raw.worldName)
  if (!worldName) errors.push('ワールド名 (worldName) を入力してください。')
  const versionValid = typeof raw.schemaVersion === 'number' && Number.isInteger(raw.schemaVersion)
    && raw.schemaVersion >= 1 && raw.schemaVersion <= int32Max
  if (!versionValid) errors.push(`schemaVersion は 1 から ${int32Max} までの整数で指定してください。`)
  const schemaVersion = versionValid ? raw.schemaVersion as number : 1
  const rawFields = Array.isArray(raw.fields) ? raw.fields : null
  if (!rawFields || rawFields.length === 0) errors.push('PlayerData フィールドを 1 つ以上追加してください。')

  const fields: PlayerDataField[] = []
  const fieldUsages: PlayerDataFieldUsage[] = []
  const seenKeys = new Set<string>()
  let totalBytes = bytes(schemaVersionKey) + 4 + 4 // Int32 value and Int entry overhead
  let dictionaryCount = 0
  if (rawFields) {
    for (let i = 0; i < rawFields.length; i++) {
      const fieldName = `フィールド ${i + 1}`
      const rawField = rawFields[i] as Partial<PlayerDataField> | null | undefined
      if (!rawField || typeof rawField !== 'object') {
        errors.push(`${fieldName} が無効です（null または未定義）。`)
        continue
      }
      const key = text(rawField.key)
      if (!key) errors.push(`${fieldName} のキーを入力してください。`)
      else {
        if (!keyPattern.test(key))
          errors.push(`${fieldName} のキー「${key}」は 64 文字以内の ASCII 英数字・_・.・- で、英字または _ から始めてください。`)
        if (key.toLowerCase() === schemaVersionKey) errors.push(`PlayerData の予約キーは使用できません: ${key}`)
        if (seenKeys.has(key)) errors.push(`PlayerData キーが重複しています: ${key}`)
        seenKeys.add(key)
      }
      const requestedType = rawField.type
      const validType = !!requestedType && PLAYER_DATA_TYPES.includes(requestedType)
      if (!validType) errors.push(`${fieldName} の type が無効です。`)
      const type = (validType ? requestedType : 'String') as PlayerDataValueType
      const rawDefaultValue = typeof rawField.defaultValue === 'string' ? rawField.defaultValue : ''
      const defaultValue = type === 'String' ? rawDefaultValue : rawDefaultValue.trim()
      if (typeof rawField.defaultValue !== 'string') errors.push(`${fieldName} の defaultValue は文字列で指定してください。`)
      validateDefault(fieldName, type, defaultValue, errors)

      const usesStringBytes = type === 'String' || type === 'DataDictionary'
      const maxValid = typeof rawField.maxStringBytes === 'number' && Number.isInteger(rawField.maxStringBytes)
        && rawField.maxStringBytes >= 0 && rawField.maxStringBytes <= PLAYER_DATA_LIMIT_BYTES
      if (usesStringBytes && !maxValid) errors.push(`${fieldName} の maxStringBytes は 0 から ${PLAYER_DATA_LIMIT_BYTES} の整数で指定してください。`)
      const maxStringBytes = maxValid ? rawField.maxStringBytes as number : 0
      const defaultBytes = bytes(defaultValue)
      if (usesStringBytes && defaultBytes > maxStringBytes)
        errors.push(`${fieldName} の初期値 (${defaultBytes} B) が maxStringBytes (${maxStringBytes} B) を超えています。`)
      if (usesStringBytes && Math.max(defaultBytes, maxStringBytes) > 4096)
        warnings.push(`${fieldName}「${key}」の文字列容量が大きいため、Quest を含む全プラットフォームで保存量と通信量を確認してください。`)
      if (type === 'DataDictionary') dictionaryCount++

      const keyBytes = bytes(key)
      let valueBytes = 0
      let overheadBytes = 4
      if (type === 'Bool') valueBytes = 1
      if (type === 'Int' || type === 'Float') valueBytes = 4
      if (type === 'Vector3') { valueBytes = 12; overheadBytes = 8 }
      if (type === 'Quaternion') { valueBytes = 16; overheadBytes = 8 }
      if (type === 'String') { valueBytes = Math.max(defaultBytes, maxStringBytes); overheadBytes = 8 }
      if (type === 'DataDictionary') { valueBytes = Math.max(defaultBytes, maxStringBytes); overheadBytes = 12 }
      const estimatedBytes = keyBytes + overheadBytes + valueBytes
      totalBytes += estimatedBytes
      const id = text(rawField.id) || `field-${i + 1}`
      fields.push({
        id, key, type, defaultValue, maxStringBytes,
        description: typeof rawField.description === 'string' ? rawField.description : '',
        syncViaPlayerObject: rawField.syncViaPlayerObject === true,
      })
      fieldUsages.push({ id, key, type, keyBytes, valueBytes, overheadBytes, estimatedBytes })
    }
  }

  if (totalBytes > PLAYER_DATA_LIMIT_BYTES)
    errors.push(`PlayerData の推定容量が 100 KiB / プレイヤー上限を超えています (${totalBytes} / ${PLAYER_DATA_LIMIT_BYTES} B)。`)
  else if (totalBytes > PLAYER_DATA_LIMIT_BYTES * PLAYER_DATA_WARN_RATIO)
    warnings.push(`PlayerData の推定使用率が 75% を超えています (${(100 * totalBytes / PLAYER_DATA_LIMIT_BYTES).toFixed(1)}%)。`)
  if (dictionaryCount > 4)
    warnings.push(`DataDictionary が ${dictionaryCount} 件あります。JSON への変換コストと容量を抑えるため、キーを分割しすぎず設計を見直してください。`)
  if (raw.usePlayerObject === true || fields.some(item => item.syncViaPlayerObject))
    warnings.push('VRCPlayerObject 併用時は PlayerData と同期変数の復元完了を OnPlayerRestored で待ち、同じ値の二重保存を避けてください。')

  const notes = [
    '推定容量はキー名の UTF-8 バイト数、型別の値サイズ、保守的なオーバーヘッドの合計です。スキーマバージョンの保存分も含みます。実際のサーバー計測値とは異なる場合があります。',
    'DataDictionary は PlayerData のネイティブ型ではないため、VRCJson で JSON 文字列へ変換して保存します。JSON オブジェクトと文字列キーのみを使用してください。',
    'PlayerData / VRCPlayerObject / VRCJson は PC と Quest の Worlds SDK で利用できます。実機で OnPlayerRestored 後の読み書きと再入室時の復元を確認してください。',
    '既存キーは削除できません。schemaVersion を更新し、移行フックで旧キーから新キーへ値を移してください。',
  ]
  const status: PlayerDataEvaluationReport['status'] = errors.length ? 'error' : warnings.length ? 'warn' : 'ok'
  const normalized: PlayerDataSpec = {
    worldName, schemaVersion,
    usePlayerObject: raw.usePlayerObject === true,
    autoSaveOnChange: raw.autoSaveOnChange === true,
    fields,
  }
  const report: PlayerDataEvaluationReport = {
    fieldCount: fields.length,
    fieldUsages,
    totalBytes,
    limitBytes: PLAYER_DATA_LIMIT_BYTES,
    remainingBytes: PLAYER_DATA_LIMIT_BYTES - totalBytes,
    usagePercent: 100 * totalBytes / PLAYER_DATA_LIMIT_BYTES,
    status,
    questCompatible: errors.length === 0,
    errors,
    warnings,
    notes,
  }
  return { spec: normalized, report }
}

export function evaluatePlayerData(spec: PlayerDataSpec): PlayerDataEvaluationReport {
  return analyze(spec).report
}

function floatLiteral(value: number) {
  const rounded = Math.fround(value)
  if (!Number.isFinite(rounded)) throw new RangeError('C# float の範囲外です。')
  return (Object.is(rounded, -0) ? '0' : String(rounded)) + 'f'
}

function defaultLiteral(field: PlayerDataField): string {
  if (field.type === 'Bool') return field.defaultValue
  if (field.type === 'Int') return String(Number(field.defaultValue))
  if (field.type === 'Float') return floatLiteral(Number(field.defaultValue))
  if (field.type === 'String' || field.type === 'DataDictionary') return quote(field.defaultValue)
  const values = vector(field.defaultValue, field.type === 'Vector3' ? 3 : 4) as number[]
  return `new ${field.type}(${values.map(floatLiteral).join(', ')})`
}

function csharpType(type: PlayerDataValueType) {
  if (type === 'Bool') return 'bool'
  if (type === 'Int') return 'int'
  if (type === 'Float') return 'float'
  if (type === 'String') return 'string'
  return type
}

function fieldDeclaration(field: PlayerDataField, index: number) {
  const type = csharpType(field.type)
  const initial = field.type === 'DataDictionary' ? 'new DataDictionary()' : defaultLiteral(field)
  return `    private const string Key${index} = ${quote(field.key)};
    // ${quote(field.description || field.key)}
    private ${type} value${index} = ${initial};
    private bool preserveRaw${index} = false;`
}

function loadField(field: PlayerDataField, index: number) {
  const dictionary = field.type === 'DataDictionary'
  const loaded = dictionary ? `json${index}` : `loaded${index}`
  const restore = dictionary ? `if (!TryDeserializeDictionary(${loaded}, out value${index}))
            {
                preserveRaw${index} = true;
                Debug.LogWarning("DataDictionary の復元に失敗したため元のデータを保持します: " + Key${index}, this);
            }` : `value${index} = ${loaded};`
  const fallback = dictionary
    ? `TryDeserializeDictionary(${defaultLiteral(field)}, out value${index});`
    : `value${index} = ${defaultLiteral(field)};`
  return `        preserveRaw${index} = false;
        ${dictionary ? 'string' : csharpType(field.type)} ${loaded};
        if (PlayerData.TryGet${dictionary ? 'String' : field.type}(player, Key${index}, out ${loaded}))
        {
            ${restore}
        }
        else
        {
            ${fallback}
            preserveRaw${index} = PlayerData.HasKey(player, Key${index});
            if (!preserveRaw${index}) needsSave = true;
        }`
}

function saveField(field: PlayerDataField, index: number) {
  const save = field.type === 'DataDictionary' ? 'SaveDictionary' : `PlayerData.Set${field.type}`
  return `        if (!preserveRaw${index}) ${save}(Key${index}, value${index});`
}

function accessors(field: PlayerDataField, index: number) {
  const type = csharpType(field.type)
  return `    public ${type} GetField${index}() { return value${index}; }

    public void SetField${index}(${type} next)
    {
        value${index} = next;
        if (AutoSaveOnChange) SaveLocal();
    }`
}

function storeScript(spec: PlayerDataSpec) {
  const declarations = spec.fields.map((item, i) => fieldDeclaration(item, i + 1)).join('\n\n')
  const loads = spec.fields.map((item, i) => loadField(item, i + 1)).join('\n')
  const saves = spec.fields.map((item, i) => saveField(item, i + 1)).join('\n')
  const methods = spec.fields.map((item, i) => accessors(item, i + 1)).join('\n\n')
  const hasDictionary = spec.fields.some(item => item.type === 'DataDictionary')
  return `using UdonSharp;
using UnityEngine;
${hasDictionary ? 'using VRC.SDK3.Data;\n' : ''}using VRC.SDK3.Persistence;
using VRC.SDKBase;

[UdonBehaviourSyncMode(BehaviourSyncMode.None)]
public class VRForgePlayerDataStore : UdonSharpBehaviour
{
    private const int SchemaVersion = ${spec.schemaVersion};
    private const string SchemaVersionKey = ${quote(schemaVersionKey)};
    private const bool AutoSaveOnChange = ${csharpBool(spec.autoSaveOnChange)};
    private bool restored;
    private bool hasNewerSchema;
    private bool unreadableSchema;
    private bool missingSchema;

${declarations}

    public override void OnPlayerRestored(VRCPlayerApi player)
    {
        if (!Utilities.IsValid(player) || !player.isLocal) return;
        restored = false;
        hasNewerSchema = false;
        unreadableSchema = false;
        missingSchema = false;
        bool needsSave = false;
        int savedVersion;
        if (!PlayerData.TryGetInt(player, SchemaVersionKey, out savedVersion))
        {
            unreadableSchema = PlayerData.HasKey(player, SchemaVersionKey);
            missingSchema = !unreadableSchema;
            needsSave = missingSchema;
            if (unreadableSchema) Debug.LogWarning("保存済みスキーマ版を読み取れないため上書きをスキップします。", this);
        }
        else if (savedVersion < SchemaVersion)
        {
            OnSchemaMigrated(savedVersion, SchemaVersion);
            PlayerData.SetInt(SchemaVersionKey, SchemaVersion);
            needsSave = true;
        }
        else if (savedVersion > SchemaVersion)
        {
            hasNewerSchema = true;
            Debug.LogWarning("保存済みスキーマ版が新しいため上書きをスキップします。", this);
        }
${loads}
        restored = true;
        if (AutoSaveOnChange && needsSave && !hasNewerSchema && !unreadableSchema) SaveLocal();
        OnPlayerDataReady();
    }

    // スキーマ更新時は旧キーから新キーへの移行をここへ追加します。
    public void OnSchemaMigrated(int previousVersion, int nextVersion)
    {
        Debug.Log("VR Forge PlayerData migration: " + previousVersion + " -> " + nextVersion);
    }

    // UI やゲーム側の初期化はこのカスタムイベントから呼び出します。
    public void OnPlayerDataReady() { }

    public void SaveLocal()
    {
        if (!restored)
        {
            Debug.LogWarning("OnPlayerRestored の完了前は PlayerData を保存できません。", this);
            return;
        }
        if (hasNewerSchema || unreadableSchema) return;
        VRCPlayerApi player = Networking.LocalPlayer;
        if (!Utilities.IsValid(player)) return;
        if (missingSchema)
        {
            PlayerData.SetInt(SchemaVersionKey, SchemaVersion);
            missingSchema = false;
        }
${saves}
    }

${methods}
${hasDictionary ? `
    private bool TryDeserializeDictionary(string json, out DataDictionary result)
    {
        DataToken token;
        if (VRCJson.TryDeserializeFromJson(json, out token) && token.TokenType == TokenType.DataDictionary)
        {
            result = token.DataDictionary;
            return true;
        }
        result = new DataDictionary();
        return false;
    }

    private void SaveDictionary(string key, DataDictionary dictionary)
    {
        DataToken token;
        if (VRCJson.TrySerializeToJson(dictionary, JsonExportType.Minify, out token) && token.TokenType == TokenType.String)
        {
            PlayerData.SetString(key, token.String);
        }
        else
        {
            Debug.LogWarning("DataDictionary の JSON 変換に失敗したため保存をスキップしました: " + key, this);
        }
    }
` : ''}
    public override void OnPlayerDataStorageWarning(VRCPlayerApi player)
    {
        if (Utilities.IsValid(player) && player.isLocal) Debug.LogWarning("PlayerData が容量警告域です。", this);
    }

    public override void OnPlayerDataStorageExceeded(VRCPlayerApi player)
    {
        if (Utilities.IsValid(player) && player.isLocal) Debug.LogError("PlayerData が 100 KiB / プレイヤー上限を超えました。", this);
    }
${spec.usePlayerObject ? `
    // VRCPlayerObject 連携:
    // 同期変数を持つ UdonBehaviour と同じ GameObject に VRCEnablePersistence を追加します。
    // Start / OnDeserialization ではなく OnPlayerRestored 後に復元値を扱ってください。
    // PlayerData と VRCPlayerObject の同期変数へ同じ値を二重保存しないでください。
` : ''}}
`
}

function setupScript(spec: PlayerDataSpec, report: PlayerDataEvaluationReport) {
  return `#if UNITY_EDITOR && VRC_SDK_VRCSDK3
using UnityEditor;
using UnityEngine;
${spec.usePlayerObject ? 'using VRC.SDK3.Components;\n' : ''}
public static class VRForgePlayerDataSetup
{
    [MenuItem("Tools/VR Forge/PlayerData Setup")]
    public static void Setup()
    {
        var root = new GameObject(${quote('VRForge_PlayerData')});
        Undo.RegisterCreatedObjectUndo(root, "VR Forge PlayerData Setup");
        if (Selection.activeTransform) root.transform.SetParent(Selection.activeTransform, false);
        Undo.AddComponent<VRForgePlayerDataStore>(root);
${spec.usePlayerObject ? `        var playerObjectTemplate = new GameObject("VRForge_PlayerObjectTemplate");
        Undo.RegisterCreatedObjectUndo(playerObjectTemplate, "VR Forge PlayerData Setup");
        Undo.AddComponent<VRCPlayerObject>(playerObjectTemplate);
        Undo.AddComponent<VRCEnablePersistence>(playerObjectTemplate);
` : ''}        Selection.activeGameObject = root;
        Debug.Log(${quote(`VR Forge: ${spec.worldName} / schema ${spec.schemaVersion} / ${report.totalBytes} B (${report.usagePercent.toFixed(1)}%)`)}, root);
    }
}
#endif
`
}

function markdown(value: string) {
  return value.replace(/[|\r\n]/g, ' ')
}

export function generatePlayerDataBundle(input: PlayerDataSpec): GeneratedFile[] {
  const analyzed = analyze(input)
  const { spec, report } = analyzed
  if (report.errors.length) throw new RangeError(report.errors.join('\n'))
  const rows = spec.fields.map((item, i) => {
    const usage = report.fieldUsages[i]
    return `| ${i + 1} | ${markdown(item.key)} | ${item.type} | ${markdown(item.defaultValue)} | ${usage.estimatedBytes} | ${item.syncViaPlayerObject ? 'ON' : 'OFF'} | ${markdown(item.description)} |`
  }).join('\n')
  const readme = `# Udon PlayerData 導入ガイド（${spec.worldName}）

1. VCC で最新の VRChat Worlds SDK と UdonSharp を導入したプロジェクトに、.unitypackage をインポートするか ZIP の中身を Assets へ配置します。
2. Unity の再コンパイル後、Project で右クリック → Create → VRChat → Udon → Udon Program Asset / U# Program Asset から UdonSharpProgramAsset を作成し、Source Script に VRForgePlayerDataStore.cs を割り当てます。
3. Tools → VR Forge → PlayerData Setup を実行します。VRForge_PlayerData 上の VRForgePlayerDataStore に対応する Udon Behaviour の Program Source に、作成したアセットを設定します。
4. UdonBehaviour から GetField1 などの getter で値を読み、SetField1 などの setter で更新します。autoSaveOnChange が OFF の場合は更新後に SaveLocal を呼びます。
5. 読み書きは必ず OnPlayerRestored の完了後に行います。UI やゲーム側の初期化は OnPlayerDataReady カスタムイベントへ接続します。
6. Build & Test で値の保存、ワールド再入室後の復元、別プレイヤーのデータ隔離を PC / Quest 実機で確認します。

## スキーマ
| # | キー | 型 | 初期値 | 推定バイト | PlayerObject 併用 | 説明 |
| --- | --- | --- | --- | --- | --- | --- |
${rows}

- schemaVersion: ${spec.schemaVersion}
- 推定容量: ${report.totalBytes} / ${report.limitBytes} B（${report.usagePercent.toFixed(1)}%）
- 自動保存: ${spec.autoSaveOnChange ? 'ON' : 'OFF（SaveLocal が必要）'}
- VRCPlayerObject: ${spec.usePlayerObject ? '併用' : '未使用'}

## 容量と型
100 KiB はワールド内の全 PlayerData を合わせた 1 プレイヤーあたりの上限です。この推定値にはキー名、値、保守的なオーバーヘッドを含みます。String は maxStringBytes を確保量として計算します。DataDictionary は VRCJson で JSON 文字列に変換するため、JSON オブジェクト・文字列キー・JSON 対応値だけを使用します。Bool / Int / Float / String / Vector3 / Quaternion は対応する TryGet / Set メソッドを使い、別の型で上書きしないでください。

## スキーマ移行
既存キーは削除できません。キー名や型を変更する場合は schemaVersion を増やし、VRForgePlayerDataStore.cs の OnSchemaMigrated に旧キーの TryGet と新キーの Set を追加します。保存済みの版が古い場合だけ、各フィールドの読み込み前に移行します。保存済みの版が新しい場合や版を読み取れない場合は保存を停止します。復元に失敗した辞書や型が一致しないキーは、手動保存でも上書きしません。

## VRCPlayerObject 併用
${spec.usePlayerObject
    ? 'セットアップは VRForge_PlayerData とは別に VRForge_PlayerObjectTemplate を作成し、VRCPlayerObject と VRCEnablePersistence を追加します。同期変数を持つ UdonBehaviour はこのテンプレートに追加してください。PlayerData と PlayerObject の同期変数に同じ値を二重保存せず、OnPlayerRestored 後に復元値を適用してください。'
    : '同期 Transform や [UdonSynced] 変数を永続化したい場合にだけ VRCPlayerObject を追加します。VRCPlayerObject と VRCEnablePersistence を設定し、PlayerData との役割を分けてください。'}
`
  const manifest = {
    ...spec,
    playerDataLimitBytes: PLAYER_DATA_LIMIT_BYTES,
    estimatedBytes: report.totalBytes,
    remainingBytes: report.remainingBytes,
    usagePercent: report.usagePercent,
    questCompatible: report.questCompatible,
    dataDictionaryEncoding: 'VRCJson minified JSON stored with PlayerData.SetString',
    warnings: report.warnings,
  }
  return [
    { filename: 'VRForgePlayerDataStore.cs', language: 'csharp', content: storeScript(spec) },
    { filename: 'Editor/VRForgePlayerDataSetup.cs', language: 'csharp', content: setupScript(spec, report) },
    { filename: 'playerdata-schema.json', language: 'json', content: JSON.stringify(manifest, null, 2) + '\n' },
    { filename: 'README.md', language: 'markdown', content: readme },
  ]
}
