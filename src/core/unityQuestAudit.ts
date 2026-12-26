import type { UnityQuestAuditScan, UnityQuestTexture } from '@/lib/tauriBridge'

const MiB = 2 ** 20
export const SAMPLE_UNITY_QUEST_AUDIT: UnityQuestAuditScan = {
  entriesScanned: 312, truncated: false,
  textures: [
    { relativePath: 'Assets/Avatar/衣装/BaseColor.png', bytes: 12 * MiB, maxTextureSize: 4096,
      textureCompression: 0, mipmapEnabled: false, androidOverridden: false, androidMaxTextureSize: null },
    { relativePath: 'Assets/Avatar/Hair.png', bytes: 5 * MiB, maxTextureSize: 4096,
      textureCompression: 1, mipmapEnabled: true, androidOverridden: true, androidMaxTextureSize: 2048 },
    { relativePath: 'Assets/Avatar/Eyes.png', bytes: 350000, maxTextureSize: 2048,
      textureCompression: 1, mipmapEnabled: true, androidOverridden: true, androidMaxTextureSize: 512 },
  ],
  materials: [
    { relativePath: 'Assets/Avatar/Body.mat', name: 'Body', shaderName: 'lilToon', incompatible: true, unverified: false },
    { relativePath: 'Assets/Avatar/Boots.mat', name: 'Boots', shaderName: 'Standard', incompatible: true, unverified: false },
    { relativePath: 'Assets/Avatar/Eyes.mat', name: 'Eyes', shaderName: 'VRChat/Mobile/Toon Lit', incompatible: false, unverified: false },
  ],
  audio: [{ relativePath: 'Assets/Audio/Loop.wav', bytes: 3 * MiB }],
  meshes: [{ relativePath: 'Assets/Avatar/Model.fbx', bytes: 24 * MiB }],
}

export function isQuestShaderCompatible(name: string) {
  return /^(?:VRChat\/Mobile|Mobile|Unlit)\/.+/.test(name)
}

function effectiveSize(t: UnityQuestTexture) {
  return (t.androidOverridden ? t.androidMaxTextureSize : null) ?? t.maxTextureSize
}

function textureIssues(t: UnityQuestTexture) {
  const size = effectiveSize(t)
  return [size > 1024 && `最大 ${size} px`, !size && t.bytes >= 4 * MiB && '大容量・上限不明',
    t.textureCompression === 0 && '非圧縮', t.mipmapEnabled === false && 'ミップマップ無効'].filter(Boolean).join(' / ')
}

type Category = 'materials' | 'textures' | 'audio' | 'meshes'
type Finding = { category: Category; relativePath: string; detail: string }
export interface UnityQuestAuditReport {
  score: number
  status: 'ok' | 'warn' | 'critical'
  counts: Record<Category, number>
  findings: Finding[]
  estimatedTextureSavingsBytes: number
}

export function evaluateUnityQuestAudit(scan: UnityQuestAuditScan): UnityQuestAuditReport {
  const findings: Finding[] = []
  const counts = { materials: 0, textures: 0, audio: 0, meshes: 0 }
  function add(category: Category, relativePath: string, detail: string) {
    findings.push({ category, relativePath, detail })
    counts[category]++
  }
  let incompatibleCount = 0
  for (const m of scan.materials) {
    if (m.unverified) add('materials', m.relativePath, [m.name, 'シェーダー未確認'].filter(Boolean).join(' · '))
    else if (m.incompatible) {
      incompatibleCount++
      add('materials', m.relativePath, [m.name, m.shaderName].filter(Boolean).join(' · '))
    }
  }
  let savings = 0
  for (const t of scan.textures) {
    const issues = textureIssues(t)
    if (!issues) continue
    const source = t.androidOverridden ? 'Android' : '共通設定'
    add('textures', t.relativePath, `${(t.bytes / MiB).toFixed(1)} MiB · ${source} · ${issues}`)
    // Source bytes scaled by pixel area. Actual dimensions and GPU residency are unknown.
    const size = effectiveSize(t)
    if (size > 1024) savings += t.bytes * (1 - (1024 / size) ** 2)
  }
  for (const category of ['meshes', 'audio'] as const) {
    for (const file of scan[category]) {
      const threshold = category === 'meshes' ? 15 : /\.(wav|aiff)$/i.test(file.relativePath) ? 1 : 2
      if (file.bytes >= threshold * MiB) add(category, file.relativePath, (file.bytes / MiB).toFixed(1) + ' MiB')
    }
  }
  const score = Math.max(0, 100 - incompatibleCount * 15 - counts.textures * 8 - counts.meshes * 5 - counts.audio * 3)
  return { score, counts, findings, estimatedTextureSavingsBytes: Math.round(savings),
    status: incompatibleCount || score < 60 ? 'critical' : findings.length || scan.truncated ? 'warn' : 'ok' }
}

function literal(value: string) {
  return JSON.stringify(value).replace(/[\u0085\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
}

export function generateQuestAuditFixBundle(scan: UnityQuestAuditScan, report: UnityQuestAuditReport) {
  const flagged = new Set(report.findings.filter(f => f.category === 'textures').map(f => f.relativePath))
  const targets = new Map<string, number>()
  for (const texture of scan.textures.filter(t => flagged.has(t.relativePath) && textureIssues(t)
    && t.relativePath.startsWith('Assets/') && !t.relativePath.split(/[\\/]/).some(p => p === '..' || p === '.')
    && /\.(png|jpe?g|tga|psd|tiff?)$/i.test(t.relativePath))) {
    const size = effectiveSize(texture)
    targets.set(texture.relativePath, Math.min(size || 1024, 1024))
  }
  const manual = scan.materials.filter(m => m.incompatible && !m.unverified)
  const script = `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class VRForge_QuestAuditFixEditor
{
    [MenuItem("VRForge/Quest Audit/Apply Android Texture Overrides")]
    public static void Apply()
    {
        var targets = new System.Collections.Generic.Dictionary<string, int> {
${[...targets].map(([path, size]) => '            { ' + literal(path) + ', ' + size + ' },').join('\n')}
        };
        int updated = 0, skipped = 0;
        AssetDatabase.StartAssetEditing();
        try
        {
            foreach (var target in targets)
            {
                string path = target.Key;
                int targetMaxSize = target.Value;
                try
                {
                    var importer = AssetImporter.GetAtPath(path) as TextureImporter;
                    if (importer == null || importer.assetPath != path) { skipped++; continue; }
                    var settings = importer.GetPlatformTextureSettings("Android");
                    settings.name = "Android";
                    var currentMax = settings.overridden && settings.maxTextureSize > 0 ? settings.maxTextureSize : (importer.maxTextureSize > 0 ? importer.maxTextureSize : targetMaxSize);
                    settings.maxTextureSize = Mathf.Min(currentMax, targetMaxSize);
                    settings.overridden = true;
                    settings.format = TextureImporterFormat.ASTC_6x6;
                    settings.textureCompression = TextureImporterCompression.Compressed;
                    if (importer.textureCompression == TextureImporterCompression.Uncompressed)
                        importer.textureCompression = TextureImporterCompression.Compressed;
                    importer.SetPlatformTextureSettings(settings);
                    importer.mipmapEnabled = true;
                    importer.SaveAndReimport();
                    updated++;
                }
                catch (System.Exception error)
                {
                    skipped++;
                    Debug.LogWarning(path + " " + error.Message);
                }
            }
        }
        finally
        {
            AssetDatabase.StopAssetEditing();
        }
        Debug.Log($"Quest Audit updated {updated}, skipped {skipped}");
${manual.map(m => '        Debug.LogWarning(' + literal('手動でシェーダーを変更してください ' + m.relativePath + ' (' + m.shaderName + ')') + ');').join('\n')}
    }
}
#endif
`
  const labels = { materials: 'シェーダー要確認', textures: 'テクスチャ', meshes: 'メッシュ', audio: '音声' }
  const markdown = ['# Quest 互換性監査', '', `スコア ${report.score}/100 · ${scan.entriesScanned} 項目を走査`,
    scan.truncated ? '部分結果です。未確認のアセットがあります。' : '',
    `解像度から推定した削減量 約 ${(report.estimatedTextureSavingsBytes / MiB).toFixed(1)} MiB（元ファイル容量換算）`,
    '', 'Android のテクスチャを最大 1024 px、ASTC 6×6 に設定します。共通設定では非圧縮を圧縮に変更し、ミップマップを有効にします。',
    '未確認のシェーダーは互換性を確認し、非対応の場合は手動で変更してください。音声とメッシュは容量を確認してください。', '', '## 優先順',
    ...report.findings.map(f => '    ' + labels[f.category] + ' ' + literal(f.relativePath) + ' ' + literal(f.detail)),
    report.findings.length ? '' : '指摘なし'].join('\n')
  return [
    { filename: 'VRForge_QuestAuditFixEditor.cs', content: script },
    { filename: 'QuestAuditReport.md', content: markdown },
    { filename: 'QuestAuditReport.json', content: JSON.stringify({ scan, report }, null, 2) },
  ]
}
