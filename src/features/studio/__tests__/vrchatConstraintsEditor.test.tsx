import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatAssetStudioPanel } from '../VrchatAssetStudioPanel'
import { useAppStore } from '../../../store/useAppStore'
import { buildConstraintOscPad, CONSTRAINT_DESIGN_PRESETS, type ConstraintDesignSpec } from '@/core/vrchatConstraints'
import { AVATAR_GIMMICK_PRESETS } from '@/core/vrchatAvatarGimmick'
import { CONTACT_DESIGN_PRESETS } from '@/core/vrchatContacts'
import { FX_EXPRESSION_PRESETS } from '@/core/vrchatFxExpressions'

const [worldProp, twoHand, gaze, quest] = CONSTRAINT_DESIGN_PRESETS

function buttonTag(html: string, label: string) {
  return [...html.matchAll(/<button[^>]*>(?:(?!<\/button>).)*<\/button>/gs)]
    .map(([tag]) => tag).find(tag => tag.includes(label))
}

function renderWithDraft(draft: ConstraintDesignSpec | undefined) {
  const initial = useAppStore.getInitialState()
  const previous = initial.studio
  const original = { ...previous }
  try {
    initial.studio = {
      ...previous, tab: 9, vrchatAssetMode: 11, constraintDesignDraft: draft,
    }
    return renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
  } finally {
    initial.studio = original
  }
}

describe('VRC Constraint editor rendering', () => {
  it('renders the twelfth mode, controls, rank card and bundle actions', () => {
    const html = renderWithDraft(worldProp)
    expect(html).toMatch(/<button[^>]+aria-pressed="true"[^>]*>VRC Constraint<\/button>/)
    expect(html).toMatch(/PC ランク <strong[^>]*>Excellent<\/strong>/)
    expect(html).toMatch(/Quest ランク <strong[^>]*>Excellent<\/strong>/)
    for (const text of [
      'VRC Constraint 設計', 'Constraint 数 1', '最大 Depth 0',
      '同期ビット 1 / 256 bit', 'MA 統合', 'GlobalWeight', 'NestingDepth', 'FreezeToWorld',
      'SolveInLocalSpace', '軸ロック', 'ソースを追加', 'Constraint を追加', '同期トグル',
      'PropWorldDrop', 'OSC ライブテストへ送る', '.unitypackage 保存', 'ZIP 保存',
      'Editor/VRForgeConstraintSetup_',
    ]) expect(html).toContain(text)
    expect(buttonTag(html, 'OSC ライブテストへ送る')).toMatch(/^<button(?![^>]*disabled)/)
    expect(buttonTag(html, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  })

  it('switches preset content and disables OSC when no synced toggle exists', () => {
    const second = renderWithDraft(twoHand)
    expect(second).toContain('両手持ち・収納切替')
    expect(second).toContain('TwoHandHold')
    expect(second).toMatch(/<option[^>]*>両手持ち・収納切替<\/option>/)

    const third = renderWithDraft(gaze)
    expect(third).toContain('視線追従アクセサリ')
    expect(third).toContain('VRCLookAtConstraint')
    expect(third).toContain('VRCAimConstraint')
    expect(third).toContain('同期ビット 0 / 256 bit')
    expect(buttonTag(third, 'OSC ライブテストへ送る')).toContain('disabled')

    const fourth = renderWithDraft(quest)
    expect(fourth).toContain('Quest 軽量追従')
    expect(fourth).toContain('SDK3 直接')
    expect(fourth).toContain('Constraint 数 2')
    expect(fourth).toContain('最大 Depth 2')
    expect(buttonTag(fourth, 'OSC ライブテストへ送る')).toContain('disabled')
  })

  it('renders multiple constraints and sources with delete controls', () => {
    const multi: ConstraintDesignSpec = {
      ...twoHand,
      constraints: [
        { ...twoHand.constraints[0], id: 'a', name: '両手A' },
        {
          ...worldProp.constraints[0], id: 'b', name: '固定B',
          sources: [
            { id: 's1', sourcePath: 'RightHand', weight: 1 },
            { id: 's2', sourcePath: 'LeftHand', weight: 0.5 },
          ],
        },
      ],
    }
    const html = renderWithDraft(multi)
    expect(html).toContain('Constraint（2）')
    expect(html).toContain('両手A')
    expect(html).toContain('固定B')
    expect(html).toContain('ソース（2）')
    expect(html).toContain('RightHand')
    expect(html).toContain('LeftHand')
    expect(html).toContain('aria-label="Constraint 1を削除"')
    expect(html).toContain('aria-label="Constraint 2を削除"')
    expect(html).toContain('aria-label="Constraint 2 のソース 1を削除"')
  })

  it('renders an imported draft with non-string constraint and source IDs', () => {
    const draft = {
      ...worldProp,
      constraints: [{
        ...worldProp.constraints[0],
        id: Object.create(null),
        sources: [{ id: { toString: null }, sourcePath: 'Head', weight: 1 }],
      }],
    } as unknown as ConstraintDesignSpec
    const html = renderWithDraft(draft)
    expect(html).toContain('Constraint 数 1')
    expect(html).toContain('Editor/VRForgeConstraintSetup_')
    expect(buttonTag(html, '.unitypackage 保存')).toMatch(/^<button(?![^>]*disabled)/)
  })

  it('shows validation errors and disables bundle preview and actions', () => {
    const invalid: ConstraintDesignSpec = {
      ...worldProp,
      constraints: [{ ...worldProp.constraints[0], targetPath: '', paramName: '' }],
    }
    const html = renderWithDraft(invalid)
    expect(html).toContain('role="status"')
    expect(html).toContain('設定エラー')
    expect(html).toContain('エラー　Constraint 1 の targetPath を入力してください。')
    expect(html).toContain('エラー　Constraint 1 の paramName を入力してください。')
    expect(html).not.toContain('<pre')
    expect(html).toContain('設定を修正するとプレビューを表示します。')
    for (const label of ['OSC ライブテストへ送る', '.unitypackage 保存', 'ZIP 保存']) {
      expect(buttonTag(html, label)).toContain('disabled')
    }
  })

  it('sends the constraint draft and pad to OSC and restores mode 11 with other drafts kept', () => {
    const initial = useAppStore.getInitialState()
    const initialStudio = initial.studio
    const app = useAppStore.getState()
    const previousStudio = app.studio
    const avatarDraft = { ...AVATAR_GIMMICK_PRESETS[0], avatarName: 'EditedGimmick' }
    const contactDraft = { ...CONTACT_DESIGN_PRESETS[0], avatarName: 'EditedContacts' }
    const fxDraft = { ...FX_EXPRESSION_PRESETS[0], avatarName: 'EditedFx' }
    const constraintDraft: ConstraintDesignSpec = { ...twoHand, avatarName: 'EditedConstraint' }
    try {
      app.setStudio({
        avatarGimmickDraft: avatarDraft, contactDesignDraft: contactDraft,
        fxExpressionDraft: fxDraft, constraintDesignDraft: constraintDraft, tab: 9,
      })
      const pad = buildConstraintOscPad(constraintDraft)
      app.openVrchatAssetOsc(pad, { mode: 11, draft: constraintDraft })
      expect(useAppStore.getState().studio).toMatchObject({
        tab: 0, vrchatAssetMode: 11, oscGimmickPad: pad,
        constraintDesignDraft: constraintDraft,
      })
      expect(useAppStore.getState().studio.avatarGimmickDraft).toBe(avatarDraft)
      expect(useAppStore.getState().studio.contactDesignDraft).toBe(contactDraft)
      expect(useAppStore.getState().studio.fxExpressionDraft).toBe(fxDraft)
      expect(pad.controls[0].address).toBe('/avatar/parameters/TwoHandHold')

      app.setStudio({ tab: 9 })
      initial.studio = useAppStore.getState().studio
      const html = renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
      expect(html).toMatch(/<button[^>]+aria-pressed="true"[^>]*>VRC Constraint<\/button>/)
      expect(html).toContain('EditedConstraint')
      expect(html).toContain('TwoHandHold')

      app.openVrchatAssetOsc(pad, { mode: 11, draft: constraintDraft })
      expect(useAppStore.getState().studio.avatarGimmickDraft).toBe(avatarDraft)
      expect(useAppStore.getState().studio.fxExpressionDraft).toBe(fxDraft)
    } finally {
      initial.studio = initialStudio
      useAppStore.setState({ studio: previousStudio })
    }
  })
})
