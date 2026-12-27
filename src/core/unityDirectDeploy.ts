import { buildUnityMeta, deterministicUnityGuid, normalizeUnityAssetPath, type UnityPackageEntry } from './unityPackage'

export type DeployAssetFile = { relativePath: string; bytes: Uint8Array }
export type UnityDeployPlanItem = {
  relativePath: string
  status: 'create' | 'overwrite' | 'unchanged'
  existingBytes: number | null
  nextBytes: number
}

export const EDITOR_SCRIPT_RE = /_(SetupEditor|Import|PrefabSetup|AvatarOptimizerEditor|AtlasSetupEditor|LightingSetupEditor|PhysBoneSetupEditor|FxExpressionSetupEditor|FxExpressionsSetup|ShaderPresetEditor|UdonSetupEditor|QuestAuditFixEditor|OutfitSwapEditor|ContactSetup)\.cs$/i

function editorPath(path: string) {
  if (!EDITOR_SCRIPT_RE.test(path) || path.split('/').includes('Editor')) return path
  const name = path.lastIndexOf('/') + 1
  return path.slice(0, name) + 'Editor/' + path.slice(name)
}

export function unityEntry(entry: UnityPackageEntry): UnityPackageEntry {
  return { ...entry, relativePath: editorPath(entry.relativePath) }
}

export function buildUnityDeployFiles(entries: readonly UnityPackageEntry[], rootFolder: string): DeployAssetFile[] {
  const files: DeployAssetFile[] = []
  const paths = new Set<string>()
  const encoder = new TextEncoder()
  let size = 0
  function add(relativePath: string, bytes: Uint8Array) {
    const key = relativePath.toLowerCase()
    if (paths.has(key)) throw new Error('素材パスが重複しています: ' + relativePath)
    paths.add(key)
    size += bytes.byteLength
    files.push({ relativePath, bytes })
  }
  for (const { relativePath, content, textureRole } of entries) {
    const path = editorPath(normalizeUnityAssetPath(relativePath, rootFolder))
    if (!path.startsWith('Assets/VRForge/') || path.includes('..')) {
      throw new Error('配置先は Assets/VRForge/ 内に限定されています: ' + path)
    }
    add(path, typeof content === 'string' ? encoder.encode(content) : content)
    const { yaml } = buildUnityMeta(deterministicUnityGuid(path), path, textureRole)
    add(path + '.meta', encoder.encode(yaml))
  }
  if (!files.length || files.length > 64 || size > 64 * 1024 * 1024) {
    throw new Error('配置できるのは .meta を含めて 1〜64 ファイル、合計 64 MiB までです。')
  }
  return files
}
