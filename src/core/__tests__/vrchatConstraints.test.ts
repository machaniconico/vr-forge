import { describe, expect, it } from 'vitest'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import { buildOscControlPayload } from '../vrchatOscPad'
import {
  buildConstraintOscPad, CONSTRAINT_DESIGN_PRESETS, CONSTRAINT_RANK_LIMITS, evaluateConstraintDesign as evaluate,
  generateConstraintBundle as generate, VRC_CONSTRAINT_COMPONENTS, type ConstraintDesignSpec, type ConstraintEntry,
} from '../vrchatConstraints'

const [worldProp, twoHand, gaze, quest] = CONSTRAINT_DESIGN_PRESETS
const template = quest.constraints[0]

function withConstraints(entries: ConstraintEntry[], overrides: Partial<ConstraintDesignSpec> = {}): ConstraintDesignSpec {
  return { ...worldProp, constraints: entries, ...overrides }
}

function repeat(count: number, overrides: Partial<ConstraintEntry> = {}): ConstraintDesignSpec {
  return withConstraints(Array.from({ length: count }, (_, i) => ({
    ...template, id: 'c' + i, name: 'C' + i, syncedToggle: false, paramName: '',
    sources: [{ id: 's' + i, sourcePath: 'Head', weight: 1 }], ...overrides,
  })))
}

describe('presets and bundles', () => {
  it('exports four named presets with the documented layouts', () => {
    expect(CONSTRAINT_DESIGN_PRESETS.map(spec => spec.avatarName)).toEqual([
      'ワールド固定プロップ',
      '両手持ち・収納切替',
      '視線追従アクセサリ',
      'Quest 軽量追従',
    ])
    expect(worldProp.constraints[0]).toMatchObject({
      type: 'Parent', freezeToWorld: true, syncedToggle: true, paramName: 'PropWorldDrop',
    })
    expect(twoHand.constraints[0].type).toBe('Parent')
    expect(twoHand.constraints[0].sources.map(source => source.sourcePath))
      .toEqual(['RightHand', 'LeftHand', 'Chest'])
    expect(gaze.constraints.map(entry => entry.type)).toEqual(['LookAt', 'Aim'])
    expect(quest.constraints).toHaveLength(2)
    expect(quest.constraints.every(entry => entry.type === 'Parent' && entry.nestingDepth === 2)).toBe(true)
  })

  it('evaluates every preset as valid and within the expected ranks', () => {
    for (const [i, spec] of CONSTRAINT_DESIGN_PRESETS.entries()) {
      const report = evaluate(spec)
      expect(report).toMatchObject({
        errors: [], warnings: [], status: 'ok', limitBits: 256,
        syncedBits: [1, 1, 0, 0][i],
        pcRank: 'Excellent', questRank: 'Excellent',
      })
      const files = generate(spec)
      expect(files).toHaveLength(3)
      const [script, manifest, readme] = files
      expect(script.filename).toMatch(/^Editor\/VRForgeConstraintSetup_[A-Za-z0-9_]+\.cs$/)
      expect(script.content).toMatch(/^#if VRC_SDK_VRCSDK3/)
      for (const token of [
        'VRC.SDK3.Dynamics.Constraint.Components', 'VRCConstraintBase', 'VRCConstraintSource',
        'GlobalWeight', 'FreezeToWorld', 'SolveInLocalSpace',
        'Locked', 'Sources', 'Tools/VR Forge/',
      ]) expect(script.content).toContain(token)
      for (const entry of spec.constraints)
        expect(script.content).toContain(VRC_CONSTRAINT_COMPONENTS[entry.type])
      expect(manifest.filename).toMatch(/^VRForgeConstraints_[A-Za-z0-9_]+\.json$/)
      expect(JSON.parse(manifest.content)).toMatchObject({
        ...spec, constraintCount: report.constraintCount, maxDepth: report.maxDepth,
        syncedBits: report.syncedBits, limitBits: 256, pcRank: report.pcRank, questRank: report.questRank,
      })
      expect(readme.filename).toMatch(/^README_[A-Za-z0-9_]+_Constraints\.md$/)
      for (const token of [
        'SDK 3.7', 'VRC Constraints', 'Modular Avatar', 'PC Constraints Count', 'Quest Constraint Depth',
        'Build & Test',
      ]) expect(readme.content).toContain(token)
      for (const entry of spec.constraints)
        if (entry.syncedToggle) expect(readme.content).toContain(entry.paramName)
      if (spec.useModularAvatar && report.syncedBits > 0) {
        expect(script.content).toContain('nadena.dev.modular_avatar.core.ModularAvatarParameters')
        expect(script.content).toContain('AppDomain.CurrentDomain.GetAssemblies()')
        expect(script.content).toContain('InstallModularAvatar')
        expect(readme.content).toContain('MA Parameters')
      } else if (!spec.useModularAvatar) {
        expect(script.content).not.toContain('nadena.dev')
        expect(readme.content).toContain('SDK3')
      }
    }
  })

  it('maps every constraint type to the matching component', () => {
    expect(VRC_CONSTRAINT_COMPONENTS).toEqual({
      Parent: 'VRCParentConstraint', Position: 'VRCPositionConstraint', Rotation: 'VRCRotationConstraint',
      Scale: 'VRCScaleConstraint', Aim: 'VRCAimConstraint', LookAt: 'VRCLookAtConstraint',
    })
  })

  it('generates a Bool lock and inverts axis locks for each applicable constraint field', () => {
    const types = ['Parent', 'Position', 'Rotation', 'Scale', 'Aim', 'LookAt'] as const
    const [script] = generate(withConstraints(types.map(type => ({
      ...template, type, lockAxes: { x: true, y: false, z: true },
    }))))
    expect(script.content).toContain('constraint.Locked = true;')
    expect(script.content).not.toContain('Vector3Bool')
    const expected = [['Position', 'Rotation'], ['Position'], ['Rotation'], ['Scale'], ['Rotation'], []]
    for (const [i, properties] of expected.entries()) {
      const assignments = properties.flatMap(property => [
        `constraint${i + 1}.Affects${property}X = false;`,
        `constraint${i + 1}.Affects${property}Y = true;`,
        `constraint${i + 1}.Affects${property}Z = false;`,
      ])
      expect(script.content.match(new RegExp(`constraint${i + 1}\\.Affects[^;]+;`, 'g')) ?? []).toEqual(assignments)
    }
    expect(script.content).toContain('ConfigureLookAtAxes(constraint6, false, true, false);')
    for (const axis of ['X', 'Y', 'Z']) {
      expect(script.content).toContain(`serialized.FindProperty("AffectsRotation${axis}")`)
    }
    expect(script.content).toContain('VRCLookAtConstraint は軸ロックに対応していません')
  })

  it('uses the root only for dot and skips missing targets including their toggles', () => {
    const [script] = generate(withConstraints([
      { ...template, targetPath: '.' }, worldProp.constraints[0],
    ], { useModularAvatar: false }))
    expect(script.content).toContain('var target1 = FindTarget(root, ".");')
    expect(script.content).toMatch(/if \(path == "\."\) return root;\s+var found = root\.Find\(path\);\s+if \(!found\) \{\s+Debug\.LogWarning\([^;]+;\s+return null;\s+\}\s+return found;/)
    expect(script.content).not.toContain('found ? found : root')
    const block = script.content.match(/if \(target2 != null\)\s*\{([\s\S]*?)\n        \}/)?.[1]
    expect(block).toContain('Undo.AddComponent<VRCParentConstraint>(target2.gameObject)')
    expect(block).toContain('Configure(root, constraint2,')
    expect(block).toContain('AddToggle(controller, root, constraint2,')
    expect(script.content).toContain('target2 == null ? null : new VRCExpressionParameters.Parameter')
    expect(script.content).toContain('.Where(toggle => toggle != null).ToArray()')
    expect(generate(worldProp)[0].content).toContain('System.Array.Exists(controller.parameters, p => p.name == "PropWorldDrop")')
  })

  it('applies configuration once after axes and all sources, with an SDK 3.7.6 fallback', () => {
    const [script] = generate(worldProp)
    expect(script.content).toMatch(/constraint1\.AffectsRotationZ = \w+;\s+Configure\(root, constraint1,/)
    expect(script.content).toMatch(/constraint\.Sources\.Add\([^;]+;\s+\}\s+constraint\.ApplyConfigurationChanges\(\);\s+\}/)
    expect(script.content.match(/constraint\.ApplyConfigurationChanges\(\);/g)).toHaveLength(1)
    expect(script.content).toContain('GetMethod("RequestFullNativeUpdate", System.Type.EmptyTypes)')
  })

  it('resolves sources relative to the selected avatar and skips missing transforms', () => {
    const spec = withConstraints([{
      ...template,
      sources: ['Head', 'Rig/Chest', '.', '', 'Missing'].map((sourcePath, i) => ({
        id: `source${i}`, sourcePath, weight: 1,
      })),
    }])
    expect(evaluate(spec).errors).toEqual([])
    const [script] = generate(spec)
    expect(script.content).toContain('Configure(root, constraint1,')
    expect(script.content).toContain('new string[] { "Head", "Rig/Chest", ".", "", "Missing" }')
    expect(script.content).toMatch(/string\.IsNullOrEmpty\(sourcePath\) \|\| sourcePath == "\." \? root\s+: sourcePath\.StartsWith\("\/"\) \? null : root\.Find\(sourcePath\);/)
    expect(script.content).toMatch(/if \(!source\) \{\s+Debug\.LogWarning\([^;]+;\s+continue;\s+\}\s+constraint\.Sources\.Add\(/)
    expect(script.content).not.toContain('constraint.transform.root')
    expect(script.content).not.toContain('FindTarget(root, source')
  })

  it('binds saved ON and OFF clips to the generated Constraint instance and connects its FX layers', () => {
    const spec = withConstraints([
      worldProp.constraints[0], { ...twoHand.constraints[0], defaultOn: true },
    ], { useModularAvatar: false })
    const [script] = generate(spec)
    for (const token of [
      'AddToggle(controller, root, constraint1, nameof(VRCConstraintBase.FreezeToWorld), "PropWorldDrop", false);',
      'AddToggle(controller, root, constraint2, nameof(VRCConstraintBase.IsActive), "TwoHandHold", true);',
      'Configure(root, constraint1, true, 1f, false, false,',
      'Configure(root, constraint2, true, 1f, false, false,',
      'AnimationUtility.CalculateTransformPath(constraint.transform, root)',
      'EditorCurveBinding.DiscreteCurve(path, constraint.GetType(), property)',
      'AnimationUtility.SetEditorCurve(clip, binding, AnimationCurve.Constant(0f, 1f / 60f, value))',
      'AssetDatabase.AddObjectToAsset(clip, controller);', 'AssetDatabase.SaveAssets();',
      'CreateToggleClip(controller, parameter + "_OFF", binding, 0f)',
      'CreateToggleClip(controller, parameter + "_ON", binding, 1f)',
      'AnimatorController.CreateAnimatorControllerAtPath(path)',
      'AnimatorControllerParameterType.Bool, defaultBool = defaultOn',
      'controller.AddLayer("VR Forge " + parameter);', 'layer.defaultWeight = 1f;',
      'machine.defaultState = defaultOn ? on : off;',
      'AddToggleTransition(off, on, AnimatorConditionMode.If, parameter);',
      'AddToggleTransition(on, off, AnimatorConditionMode.IfNot, parameter);',
      'transition.hasExitTime = false;', 'transition.duration = 0f;',
      'transition.AddCondition(condition, 0f, parameter);',
      'AssetDatabase.CopyAsset(AssetDatabase.GetAssetPath(existing), path)',
      'avatar.baseAnimationLayers[fxIndex].animatorController = controller;',
      'avatar.expressionParameters = asset;',
      'if (!avatar.expressionsMenu)', 'ScriptableObject.CreateInstance<VRCExpressionsMenu>()',
      'avatar.expressionsMenu = menu;',
      'name = "PropWorldDrop", valueType = VRCExpressionParameters.ValueType.Bool, defaultValue = 0f, saved = true, networkSynced = true',
      'name = "TwoHandHold", valueType = VRCExpressionParameters.ValueType.Bool, defaultValue = 1f, saved = true, networkSynced = true',
    ]) expect(script.content).toContain(token)

    const [maScript, , maReadme] = generate(worldProp)
    for (const token of [
      'InstallModularAvatar(root, controller);',
      'nadena.dev.modular_avatar.core.ModularAvatarMergeAnimator',
      'Set(animator, "animator", controller);', 'Set(animator, "layerType", "FX");',
      'Set(animator, "pathMode", "Absolute");',
      'AddParameter(list, itemType, "PropWorldDrop", "Bool", 0f, true, false);',
    ]) expect(maScript.content).toContain(token)
    expect(maReadme.content).toContain('MA Merge Animator')
    expect(maReadme.content).toContain('Path Mode を Absolute')
    expect(generate(gaze)[0].content).not.toContain('CreateFxController')
  })

  it('keeps the Editor prefix for package and direct deploy without double wrapping', () => {
    const files = generate(quest)
    const entries = files.map(file => ({ relativePath: file.filename, content: file.content }))
    const routed = entries.map(unityEntry)
    expect(routed[0].relativePath).toBe(files[0].filename)
    expect(routed[0].relativePath.startsWith('Editor/')).toBe(true)
    const rootFolder = 'Assets/VRForge/Constraints/Test'
    const path = rootFolder + '/' + routed[0].relativePath
    expect(buildUnityPackage(routed, { rootFolder }).manifest.map(entry => entry.assetPath)).toContain(path)
    expect(buildUnityDeployFiles(entries, rootFolder).map(entry => entry.relativePath)).toContain(path)
  })
})

describe('performance rank and sync budget', () => {
  it('grades PC count and depth boundaries from the table', () => {
    const countBoundaries = [[0, 'Excellent'], [1, 'Excellent'], [100, 'Excellent'], [101, 'Good'],
      [250, 'Good'], [251, 'Medium'], [300, 'Medium'], [301, 'Poor'], [350, 'Poor'], [351, 'VeryPoor']] as const
    for (const [count, rank] of countBoundaries) {
      expect(evaluate(repeat(count, { nestingDepth: 0 })).pcRank).toBe(rank)
    }
    const depthBoundaries = [[0, 'Excellent'], [1, 'Excellent'], [20, 'Excellent'], [21, 'Good'],
      [50, 'Good'], [51, 'Medium'], [80, 'Medium'], [81, 'Poor'], [100, 'Poor'], [101, 'VeryPoor']] as const
    for (const [depth, rank] of depthBoundaries) {
      const report = evaluate(repeat(1, { nestingDepth: depth }))
      expect(report.pcRank).toBe(rank)
      expect(report.maxDepth).toBe(depth)
    }
    expect(CONSTRAINT_RANK_LIMITS.pc).toEqual({
      count: { excellent: 100, good: 250, medium: 300, poor: 350 },
      depth: { excellent: 20, good: 50, medium: 80, poor: 100 },
    })
  })

  it('grades Quest count and depth boundaries from the Mobile table', () => {
    const countBoundaries = [[0, 'Excellent'], [1, 'Excellent'], [30, 'Excellent'], [31, 'Good'],
      [60, 'Good'], [61, 'Medium'], [120, 'Medium'], [121, 'Poor'], [150, 'Poor'], [151, 'VeryPoor']] as const
    for (const [count, rank] of countBoundaries) {
      expect(evaluate(repeat(count, { nestingDepth: 0 })).questRank).toBe(rank)
    }
    const depthBoundaries = [[0, 'Excellent'], [1, 'Excellent'], [5, 'Excellent'], [6, 'Good'],
      [15, 'Good'], [16, 'Medium'], [35, 'Medium'], [36, 'Poor'], [50, 'Poor'], [51, 'VeryPoor']] as const
    for (const [depth, rank] of depthBoundaries) {
      const report = evaluate(repeat(1, { nestingDepth: depth }))
      expect(report.questRank).toBe(rank)
      expect(report.maxDepth).toBe(depth)
    }
    expect(CONSTRAINT_RANK_LIMITS.quest).toEqual({
      count: { excellent: 30, good: 60, medium: 120, poor: 150 },
      depth: { excellent: 5, good: 15, medium: 35, poor: 50 },
    })
  })

  it('rates 16 constraints at depth zero Excellent on PC and Quest and documents all four limits', () => {
    const spec = repeat(16, { nestingDepth: 0 })
    const report = evaluate(spec)
    expect(report).toMatchObject({ constraintCount: 16, maxDepth: 0, pcRank: 'Excellent', questRank: 'Excellent' })
    const [, , readme] = generate(spec)
    for (const note of [
      'PC Constraints Count の上限は Excellent 100 / Good 250 / Medium 300 / Poor 350（超過は VeryPoor）です。',
      'PC Constraint Depth の上限は Excellent 20 / Good 50 / Medium 80 / Poor 100（超過は VeryPoor）です。',
      'Quest (Mobile) Constraints Count の上限は Excellent 30 / Good 60 / Medium 120 / Poor 150（超過は VeryPoor）です。',
      'Quest Constraint Depth の上限は Excellent 5 / Good 15 / Medium 35 / Poor 50（超過は VeryPoor）です。',
    ]) {
      expect(report.notes).toContain(note)
      expect(readme.content).toContain(note)
    }
  })

  it('uses the harsher of count and depth ranks for PC and Quest', () => {
    const spec = withConstraints([{ ...template, nestingDepth: 101, syncedToggle: false, paramName: '' }], { useModularAvatar: false })
    const pc = evaluate(spec)
    expect(pc.pcRank).toBe('VeryPoor')
    expect(pc.questRank).toBe('VeryPoor')

    const mixed = evaluate(repeat(101, { nestingDepth: 1 }))
    expect(mixed.pcRank).toBe('Good')
    expect(mixed.questRank).toBe('Medium')
    expect(mixed.warnings).toEqual([])
  })

  it('counts unique valid synced Bool parameter names at 1 bit each', () => {
    const spec = withConstraints([
      { ...template, id: 'a', name: 'A', syncedToggle: true, paramName: 'PropA' },
      { ...template, id: 'b', name: 'B', syncedToggle: true, paramName: 'PropB' },
      { ...template, id: 'c', name: 'C', syncedToggle: false, paramName: 'ignored' },
      { ...template, id: 'd', name: 'D', syncedToggle: true, paramName: 'IsLocal' },
      { ...template, id: 'e', name: 'E', syncedToggle: true, paramName: 'bad name' },
    ])
    const report = evaluate(spec)
    expect(report).toMatchObject({ syncedBits: 2, limitBits: 256, remainingBits: 254 })
    expect(report.errors.length).toBeGreaterThanOrEqual(2)

    const duplicate = withConstraints([
      { ...template, id: 'a', name: 'A', syncedToggle: true, paramName: 'Same' },
      { ...template, id: 'b', name: 'B', syncedToggle: true, paramName: 'Same' },
    ])
    const duplicateReport = evaluate(duplicate)
    expect(duplicateReport.syncedBits).toBe(1)
    expect(duplicateReport.errors.join()).toContain('重複')
  })

  it('allows 256 unique synced names and flags 257 as over', () => {
    const names = (count: number) => withConstraints(Array.from({ length: count }, (_, i) => ({
      ...template, id: 'c' + i, name: 'C' + i, targetPath: 'Props/C' + i, syncedToggle: true, paramName: 'Param' + i,
      sources: [{ id: 's' + i, sourcePath: 'Head', weight: 1 }],
    })))
    const exact = evaluate(names(256))
    expect(exact).toMatchObject({ syncedBits: 256, remainingBits: 0, errors: [] })
    const over = evaluate(names(257))
    expect(over).toMatchObject({ syncedBits: 257, remainingBits: -1, status: 'over' })
    expect(over.errors.join()).toContain('256')
    expect(() => generate(names(257))).toThrow(RangeError)
  })
})

describe('validation and warnings', () => {
  it('reports empty avatar name, constraint list and per-entry fields', () => {
    expect(evaluate({ ...worldProp, avatarName: '  ' }).errors.join()).toContain('avatarName')
    expect(evaluate({ ...worldProp, constraints: [] }).errors.join()).toContain('Constraint')
    expect(evaluate({ ...worldProp, constraints: [{ ...worldProp.constraints[0], name: ' ' }] }).errors.join()).toContain('name')
    expect(evaluate({ ...worldProp, constraints: [{ ...worldProp.constraints[0], targetPath: '' }] }).errors.join()).toContain('targetPath')
    expect(evaluate({ ...worldProp, constraints: [{ ...worldProp.constraints[0], sources: [] }] }).errors.join()).toContain('sources')
    expect(evaluate({ ...worldProp, constraints: [{ ...worldProp.constraints[0], sources: [{ id: 's', sourcePath: ' ', weight: 1 }] }] }).errors.join()).toContain('sourcePath')
    expect(evaluate({ ...worldProp, constraints: [{ ...worldProp.constraints[0], type: 'Unknown' as typeof template.type }] }).errors.join()).toContain('type')
  })

  it('rejects synced toggles only when both normalized target and type match', () => {
    const first = worldProp.constraints[0]
    const second = { ...first, id: 'b', paramName: 'Other', targetPath: ` ${first.targetPath} `, freezeToWorld: false }
    const unsyncedFirst = { ...first, syncedToggle: false }
    const unsyncedSecond = { ...second, syncedToggle: false }
    for (const entries of [[unsyncedFirst, second], [first, unsyncedSecond], [first, second]]) {
      const conflict = withConstraints(entries)
      expect(evaluate(conflict).errors).toEqual([expect.stringContaining(`「${first.targetPath}」の ${first.type} が複数あり`)])
      expect(() => generate(conflict)).toThrow('個別に制御できません')
    }
    const unsynced = withConstraints([unsyncedFirst, unsyncedSecond])
    expect(evaluate(unsynced).errors).toEqual([])
    expect(() => generate(unsynced)).not.toThrow()
    expect(evaluate(withConstraints([
      first, { ...second, type: 'Rotation' },
      { ...second, targetPath: 'Props/Other', paramName: 'Third' },
    ])).errors).toEqual([])
  })

  it('validates synced toggle parameter names, reserved names and duplicates', () => {
    const entry = worldProp.constraints[0]
    for (const paramName of ['', 'a b', 'a/b', '1abc', '日本語', 'a\nb']) {
      const report = evaluate({ ...worldProp, constraints: [{ ...entry, syncedToggle: true, paramName }] })
      expect(report.errors.length).toBeGreaterThan(0)
      expect(() => generate({ ...worldProp, constraints: [{ ...entry, syncedToggle: true, paramName }] })).toThrow(RangeError)
    }
    for (const paramName of ['GestureLeft', 'IsLocal', 'VRMode', 'TrackingType', 'ScaleFactor']) {
      expect(evaluate({ ...worldProp, constraints: [{ ...entry, syncedToggle: true, paramName }] }).errors.join()).toContain('予約')
    }
    expect(evaluate({ ...worldProp, constraints: [{ ...entry, syncedToggle: false, paramName: 'bad name' }] }).errors).toEqual([])
    const duplicate = evaluate({
      ...worldProp,
      constraints: [
        { ...entry, id: 'a', paramName: 'Same' },
        { ...entry, id: 'b', paramName: 'Same' },
      ],
    })
    expect(duplicate.errors.join()).toContain('重複')
  })

  it('rejects negative and non-finite nesting depths and float fields', () => {
    const entry = worldProp.constraints[0]
    for (const nestingDepth of [-1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const report = evaluate({ ...worldProp, constraints: [{ ...entry, nestingDepth }] })
      expect(report.errors.join()).toContain('nestingDepth')
      expect(report.maxDepth).toBe(0)
      expect(() => generate({ ...worldProp, constraints: [{ ...entry, nestingDepth }] })).toThrow(RangeError)
    }
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, 1e39]) {
      expect(evaluate({ ...worldProp, constraints: [{ ...entry, globalWeight: value }] }).errors.join()).toContain('globalWeight')
      expect(evaluate({
        ...worldProp,
        constraints: [{ ...entry, sources: [{ id: 's', sourcePath: 'Head', weight: value }] }],
      }).errors.join()).toContain('weight')
    }
  })

  it('survives null, sparse arrays and null entries without throwing', () => {
    expect(() => evaluate(null as unknown as ConstraintDesignSpec)).not.toThrow()
    expect(evaluate(null as unknown as ConstraintDesignSpec).errors.length).toBeGreaterThan(0)
    expect(evaluate({ ...worldProp, constraints: null } as unknown as ConstraintDesignSpec).errors.join()).toContain('Constraint')
    const sparse = new Array(2) as unknown as ConstraintDesignSpec['constraints']
    sparse[0] = template
    expect(() => evaluate({ ...worldProp, constraints: sparse })).not.toThrow()
    expect(evaluate({ ...worldProp, constraints: sparse }).errors.length).toBeGreaterThan(0)
    const withNull = { ...worldProp, constraints: [template, null, undefined] } as unknown as ConstraintDesignSpec
    expect(() => evaluate(withNull)).not.toThrow()
    expect(evaluate(withNull).errors.length).toBeGreaterThanOrEqual(2)
    expect(() => evaluate({ ...worldProp, constraints: [null] } as unknown as ConstraintDesignSpec)).not.toThrow()
    expect(() => generate({ ...worldProp, constraints: sparse })).toThrow(RangeError)
  })

  it.each([Object.assign(Object.create(null), {}), { toString: null }])(
    'normalizes non-string constraint and source IDs without coercion (%#)', malformedId => {
      const spec = withConstraints([{
        ...worldProp.constraints[0], id: malformedId,
        sources: [{ id: malformedId, sourcePath: 'Head', weight: 1 }],
      }])
      expect(evaluate(spec).errors).toEqual([])
      const [, manifest] = generate(spec)
      expect(JSON.parse(manifest.content).constraints[0]).toMatchObject({
        id: 'constraint-1', sources: [{ id: 'constraint-1-source-1' }],
      })
      expect(buildConstraintOscPad(spec).controls[0].id).toBe('PropWorldDrop')
    },
  )

  it('warns for misuse of freezeToWorld, Quest overrun, zero weights and zero source sums', () => {
    for (const type of ['Scale', 'Aim', 'LookAt'] as const) {
      const report = evaluate({ ...worldProp, constraints: [{ ...template, type, freezeToWorld: true }] })
      expect(report.errors).toEqual([])
      expect(report.status).toBe('warn')
      expect(report.warnings.join()).toContain('freezeToWorld')
      expect(() => generate({ ...worldProp, constraints: [{ ...template, type, freezeToWorld: true }] })).not.toThrow()
    }
    expect(evaluate({ ...worldProp, constraints: [{ ...template, type: 'Parent', freezeToWorld: true }] }).warnings).toEqual([])

    const questWarn = evaluate(repeat(121))
    expect(questWarn.questRank).toBe('Poor')
    expect(questWarn.warnings.join()).toContain('Quest')

    const zeroGlobal = evaluate({ ...worldProp, constraints: [{ ...template, globalWeight: 0 }] })
    expect(zeroGlobal.errors).toEqual([])
    expect(zeroGlobal.warnings.join()).toContain('globalWeight')

    const zeroSources = evaluate({
      ...worldProp,
      constraints: [{ ...template, sources: [{ id: 's', sourcePath: 'Head', weight: 0 }] }],
    })
    expect(zeroSources.errors).toEqual([])
    expect(zeroSources.warnings.join()).toContain('weight')
  })
})

describe('OSC pad, escaping and Studio integration', () => {
  it('builds Bool toggle controls from synced constraints with defaultOn values', () => {
    const pad = buildConstraintOscPad(worldProp)
    expect(pad.avatarName).toBe(worldProp.avatarName)
    expect(pad.controls).toEqual([{
      id: 'worldFixedProp', menuLabel: 'ワールド固定プロップ', paramName: 'PropWorldDrop',
      kind: 'toggle', paramType: 'Bool', optionCount: 2, defaultValue: 0, value: 0,
      synced: true, address: '/avatar/parameters/PropWorldDrop',
    }])
    const on = buildConstraintOscPad({
      ...worldProp,
      constraints: [{ ...worldProp.constraints[0], defaultOn: true }],
    })
    expect(on.controls[0]).toMatchObject({ defaultValue: 1, value: 1 })
    expect(buildOscControlPayload(on.controls[0], 1).payload).toEqual({
      address: '/avatar/parameters/PropWorldDrop', args: [{ type: 'bool', value: true }], previewJson: '[true]',
    })

    const mixed = buildConstraintOscPad({
      ...worldProp,
      constraints: [
        worldProp.constraints[0],
        { ...worldProp.constraints[0], id: 'duplicate', name: 'Duplicate', paramName: 'PropWorldDrop' },
        { ...worldProp.constraints[0], id: 'off', name: 'Off', syncedToggle: false, paramName: 'Ignored' },
        { ...worldProp.constraints[0], id: 'bad', name: 'Bad', paramName: 'bad name' },
        { ...worldProp.constraints[0], id: 'reserved', name: 'Reserved', paramName: 'IsLocal' },
      ],
    })
    expect(mixed.controls.map(control => control.paramName)).toEqual(['PropWorldDrop'])
    expect(buildConstraintOscPad(gaze).controls).toEqual([])
  })

  it('escapes C# strings with quoteCSharp and keeps generated floats finite', () => {
    const spec: ConstraintDesignSpec = {
      avatarName: '猫',
      useModularAvatar: true,
      constraints: [{
        ...worldProp.constraints[0],
        name: '帽子"\n\u2028夏',
        targetPath: '頭\\帽子"\n\u2029夏',
        paramName: 'PropWorldDrop',
        sources: [
          { id: 'a', sourcePath: '右手"\n\u0085夏', weight: 0.5 },
          { id: 'b', sourcePath: '胸\\札\u2028夏', weight: 0.25 },
        ],
      }],
    }
    const [script, manifest] = generate(spec)
    expect(script.content).toContain('帽子\\"\\n\\u2028夏')
    expect(script.content).toContain('頭\\\\帽子\\"\\n\\u2029夏')
    expect(script.content).toContain('右手\\"\\n\\u0085夏')
    expect(script.content).toContain('胸\\\\札\\u2028夏')
    expect(script.content).not.toMatch(/[\u2028\u2029\u0085]/)
    expect(script.content).toContain('new float[] { 0.5f, 0.25f }')
    expect(script.content).not.toMatch(/NaN|Infinity/)
    expect(script.content).toContain('AddParameter(list, itemType, "PropWorldDrop", "Bool", 0f, true, false);')
    const parsed = JSON.parse(manifest.content)
    expect(parsed.constraints[0].name).toBe('帽子"\n\u2028夏')
    expect(parsed.constraints[0].targetPath).toBe('頭\\帽子"\n\u2029夏')
  })
})
