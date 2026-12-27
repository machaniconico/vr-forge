import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VRCHAT_MEMORY_PRESETS, evaluateVrchatMemoryBudget } from '@/core/vrchatMemoryBudget'
import { VrchatMemoryBudgetPanel, VrchatMemoryExport } from '../VrchatMemoryBudgetPanel'

describe('VrchatMemoryBudgetPanel', () => {
  it('shows four presets, budget statuses, breakdown bars, comparisons and export controls', () => {
    const html = renderToStaticMarkup(createElement(VrchatMemoryBudgetPanel))
    for (const text of [
      ...VRCHAT_MEMORY_PRESETS.map(preset => preset.label),
      'PC ステータス', 'Quest ステータス', 'メモリ内訳', 'Before / After 比較',
      'テクスチャ VRAM', '非圧縮テクスチャ VRAM', 'メッシュ・BlendShape RAM', 'AssetBundle 推定 DL',
      '警告', '改善アクション', '.unitypackage 保存', 'Editor C# 保存', 'Markdown 保存', 'JSON 保存', 'コピー',
    ]) expect(html).toContain(text)
    expect(html).toMatch(/class="h-full bg-accent" style="width:\d+(?:\.\d+)?%"/)
    expect(html).toContain('aria-label="VRChat メモリ・DL容量予算の評価"')
    expect(html).toContain('aria-label="PC Before / After 比較"')
    expect(html).toContain('aria-label="Quest Before / After 比較"')
    expect(html).toContain('VRAM 上限 40 MB / DL 上限 10 MB')
    expect(html).not.toMatch(/#[\da-f]{3,8}\b/i)
  })

  it('shows only the selected target and enables lightmap fields for worlds', () => {
    const quest = renderToStaticMarkup(createElement(VrchatMemoryBudgetPanel, { initialPresetId: 'quest-world-100mb' }))
    expect(quest).toContain('value="quest" selected=""')
    expect(quest).toContain('Quest ステータス')
    expect(quest).not.toContain('PC ステータス')
    expect(quest).toContain('VRAM 上限 160 MB / DL 上限 100 MB')
    expect(quest).toMatch(/ライトマップ枚数<input[^>]*value="8"/)
    expect(quest).not.toMatch(/ライトマップ枚数<input[^>]*disabled/)

    const avatar = renderToStaticMarkup(createElement(VrchatMemoryBudgetPanel, { initialPresetId: 'quest-lite-avatar' }))
    expect(avatar).toMatch(/ライトマップ枚数<input[^>]*disabled/)
    expect(avatar).toMatch(/ライトマップ VRAM<\/th>(?:<td[^>]*>0\.00<\/td>){3}/)
  })

  it('renders a signed reduction for downsizing and an increase for ASTC 8×8 to 6×6', () => {
    const base = VRCHAT_MEMORY_PRESETS[0]
    const initialInput = {
      ...base,
      textures: { ...base.textures, count4k: 1, count2k: 0, count1k: 0, useMipmaps: false, questFormat: 'ASTC_8x8' },
      optimize: { ...base.optimize, downscale4kTo2k: true },
    } as const
    const downsized = renderToStaticMarkup(createElement(VrchatMemoryBudgetPanel, { initialInput }))
    expect(downsized).toMatch(/テクスチャ VRAM<\/th><td[^>]*>16\.00<\/td><td[^>]*>4\.00<\/td><td[^>]*>-12\.00<\/td>/)
    const increased = renderToStaticMarkup(createElement(VrchatMemoryBudgetPanel, {
      initialInput: { ...initialInput, optimize: { ...initialInput.optimize, downscale4kTo2k: false } },
    }))
    expect(increased).toMatch(/テクスチャ VRAM<\/th><td[^>]*>4\.00<\/td><td[^>]*>7\.12<\/td><td[^>]*>\+3\.12<\/td>/)
  })

  it.each([
    [0, 'Editor/VRForgeMemoryAudit_BoothAvatar.cs', 'UNITY_EDITOR'],
    [1, 'VRForgeMemoryReport_BoothAvatar.md', '## Before / After 比較'],
    [2, 'VRForgeMemoryReport_BoothAvatar.json', 'estimatedDownloadMb'],
  ])('previews the selected export at index %i', (initialPreview, filename, content) => {
    const report = evaluateVrchatMemoryBudget(VRCHAT_MEMORY_PRESETS[0])
    const html = renderToStaticMarkup(createElement(VrchatMemoryExport, { report, initialPreview }))
    expect(html).toContain('aria-label="' + filename + '"')
    expect(html).toContain(content)
  })
})
