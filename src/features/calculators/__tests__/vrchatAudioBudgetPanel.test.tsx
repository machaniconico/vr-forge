import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { CALCULATOR_PANELS } from '@/data/catalog'
import {
  VRCHAT_AUDIO_PRESETS, evaluateVrchatAudioBudget, normalizeVrchatAudioInput,
} from '@/core/vrchatAudioBudget'
import { VrchatAudioBudgetPanel, VrchatAudioExport } from '../VrchatAudioBudgetPanel'

describe('VrchatAudioBudgetPanel', () => {
  it('renders the panel with presets, status cards, KPI, SVG chart, table and exports', () => {
    expect(CALCULATOR_PANELS).toContainEqual(expect.objectContaining({
      id: 'vrchat-audio-budget', name: 'オーディオ・ボイス',
    }))
    const html = renderToStaticMarkup(createElement(VrchatAudioBudgetPanel))
    for (const text of [
      'VRChat オーディオ・ボイス設計', 'カフェ・雑談ワールド（20 人・同時話者 4）',
      'PC + Quest', 'ボイス減衰', '音源・圧縮設定', '最適化レバー（After）',
      'オーディオ・ボイス予算', 'PC ステータス', 'Quest ステータス',
      '音声 RAM 削減', 'Quest CPU 削減', '距離減衰カーブ',
      'Before / After 比較', '警告', '改善提案',
      '.unitypackage 保存', 'Editor C# 保存', 'U# 保存', 'Markdown 保存', 'コピー',
      'Editor/VRForgeAudioAudit_CafeVoice.cs',
      'VRForgePlayerVoice_CafeVoice.cs',
      'VRForgeAudioReport_CafeVoice.md',
    ]) expect(html).toContain(text)
    expect(html).toContain('aria-label="VRChat オーディオ・ボイス予算の評価"')
    expect(html).toContain('role="img"')
    expect(html).toContain('aria-label="距離減衰カーブ')
    expect(html).toContain('stroke="var(--color-accent)"')
    expect(html).toContain('stroke="var(--color-warning)"')
    expect(html).toMatch(/<svg[^>]*role="img"[^>]*>[\s\S]*?<\/svg>/)
    const polyline = html.match(/<polyline points="([^"]+)"/)
    expect(polyline?.[1].split(' ')).toHaveLength(42)
    expect(html).toContain('0m から 40m を 42 点で表示')
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
  })

  it('keeps the long Near and Far SVG labels on separate rows at any chart width', () => {
    const base = VRCHAT_AUDIO_PRESETS[0]
    const html = renderToStaticMarkup(createElement(VrchatAudioBudgetPanel, {
      initialInput: {
        ...base,
        voice: { ...base.voice, nearMeters: 99.5, farMeters: 199.5 },
      },
    }))

    const nearLabel = html.match(/<text\b[^>]*\by="(\d+)"[^>]*>Near 99\.5 m<\/text>/)
    const farLabel = html.match(/<text\b[^>]*\by="(\d+)"[^>]*>Far 199\.5 m<\/text>/)
    expect(Number(farLabel?.[1]) - Number(nearLabel?.[1])).toBeGreaterThanOrEqual(14)
  })

  it('switches preset content and reflects optimization checkbox values in the numbers', () => {
    const quest = renderToStaticMarkup(createElement(VrchatAudioBudgetPanel, {
      initialPresetId: 'quest-lite',
    }))
    expect(quest).toContain('Quest 軽量イベント（Streaming・Mono）')
    expect(quest).toContain('value="quest" selected=""')
    expect(quest).toContain('value="22050"')
    expect(quest).toContain('value="44100" selected=""')

    const densePreset = VRCHAT_AUDIO_PRESETS.find(p => p.id === 'dense-pcm')
    expect(densePreset).toBeDefined()
    const dense = densePreset!
    const noOptimize = {
      ...dense,
      optimize: {
        forceStreamingBgm: false,
        forceMonoSfx: false,
        capSpatialSources: false,
        useVorbisQuality70: false,
      },
    }
    const beforeHtml = renderToStaticMarkup(createElement(VrchatAudioBudgetPanel, {
      initialInput: noOptimize,
    }))
    const afterHtml = renderToStaticMarkup(createElement(VrchatAudioBudgetPanel, {
      initialInput: dense,
    }))
    expect(beforeHtml).toContain('過密・無圧縮アンチパターン（PCM・48kHz）')
    expect(beforeHtml).toContain('予算超過')
    expect(beforeHtml).toContain('118.65')
    expect(afterHtml).toContain('予算内')
    expect(afterHtml).toContain('4.89')
    expect(afterHtml).not.toEqual(beforeHtml)
    expect(afterHtml).toContain('-113.76 MB')
  })

  it('shows each capped voice count and signed RAM changes in the summary and table', () => {
    const base = normalizeVrchatAudioInput(VRCHAT_AUDIO_PRESETS[0])
    const html = renderToStaticMarkup(createElement(VrchatAudioBudgetPanel, {
      initialInput: {
        ...base, target: 'both',
        voice: { ...base.voice, activeSpeakers: 8 },
        sources: {
          ...base.sources, spatialSourceCount: 12, loadType: 'CompressedInMemory',
          bgmClipMinutes: 0.46, sfxClipCount: 0,
        },
        optimize: { ...base.optimize, capSpatialSources: true, forceStreamingBgm: true },
      },
    }))
    expect(html).toContain('同時ボイス PC 14 本 / Quest 12 本')
    expect(html).toContain('+0.05 MB（+11.11%）')
    const table = html.split('<tbody>')[1].split('</tbody>')[0].replace(/<[^>]+>/g, '')
    expect(table).toContain('PC 同時ボイス数20 本14 本-6 本')
    expect(table).toContain('Quest 同時ボイス数20 本12 本-8 本')
    expect(table).toContain('BGM RAM0.45 MB0.5 MB+0.05 MB')
    expect(table).toContain('SFX RAM0 MB0 MB0 MB')
  })

  it('switches the export preview between Editor C#, UdonSharp and Markdown files', () => {
    const input = normalizeVrchatAudioInput(VRCHAT_AUDIO_PRESETS[0])
    const report = evaluateVrchatAudioBudget(input)

    const editor = renderToStaticMarkup(createElement(VrchatAudioExport, {
      input, report, initialPreview: 0,
    }))
    expect(editor).toContain('aria-label="Editor/VRForgeAudioAudit_CafeVoice.cs"')
    expect(editor).toContain('UNITY_EDITOR')
    expect(editor).toContain('AssetDatabase.FindAssets')

    const udon = renderToStaticMarkup(createElement(VrchatAudioExport, {
      input, report, initialPreview: 1,
    }))
    expect(udon).toContain('aria-label="VRForgePlayerVoice_CafeVoice.cs"')
    expect(udon).toContain('UDONSHARP')
    expect(udon).toContain('OnPlayerJoined(VRCPlayerApi player)')

    const markdown = renderToStaticMarkup(createElement(VrchatAudioExport, {
      input, report, initialPreview: 2,
    }))
    expect(markdown).toContain('aria-label="VRForgeAudioReport_CafeVoice.md"')
    expect(markdown).toContain('# CafeVoice の VRChat オーディオ・ボイス設計')
  })
})
