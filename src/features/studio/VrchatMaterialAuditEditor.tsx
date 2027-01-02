import { Check, TriangleAlert } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import {
  buildMaterialAuditMarkdown, evaluateMaterialAudit, generateMaterialAutoFixEditorCs,
  MATERIAL_AUDIT_LIMITS, MATERIAL_AUDIT_PRESETS, MATERIAL_AUDIT_RISK_LABELS,
  MATERIAL_AUDIT_TARGET_LABELS, MATERIAL_AUDIT_TEXTURE_SIZES,
  type MaterialAuditAutoFix, type MaterialAuditSpec, type MaterialAuditTarget,
} from '@/core/vrchatMaterialAudit'
import { exportTextFile } from '@/lib/tauriBridge'

const scriptFilename = 'VRForgeMaterialBatchOptimizer.cs'
const reportFilename = 'VRForgeMaterialAudit.md'
const section = 'grid min-w-0 gap-2 border-t border-border pt-3'
const numberFields = [
  ['materialCount', 'マテリアル数', 1, 500, 1],
  ['uniqueShaderCount', 'ユニーク Shader 数', 1, 100, 1],
  ['uncompressedTextureCount', '非圧縮テクスチャ数', 0, 200, 1],
  ['mipmapMissingCount', 'Mipmap なしテクスチャ数', 0, 200, 1],
  ['activeKeywordCount', '有効キーワード数', 0, 512, 1],
  ['transparentMaterialCount', '透過マテリアル数', 0, 100, 1],
  ['gpuInstancingRatioPct', 'GPU Instancing 適用率 (%)', 0, 100, 0.1],
] as const
type NumberField = (typeof numberFields)[number]

function AuditNumberField({ field: [key, label, min, max, step], spec, change }: {
  field: NumberField; spec: MaterialAuditSpec; change: (key: NumberField[0], value: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  return <label className="field min-w-0">{label}
    <input className="num w-full tabular-nums" type="number" min={min} max={max} step={step}
      value={draft ?? spec[key]} onBlur={() => setDraft(undefined)} onChange={event => {
        const { value, valueAsNumber } = event.currentTarget
        setDraft(value)
        if (Number.isFinite(valueAsNumber)) change(key, valueAsNumber)
      }} />
  </label>
}

export function VrchatMaterialAuditEditor() {
  const headingId = useId()
  const [input, setInput] = useState<MaterialAuditSpec>(MATERIAL_AUDIT_PRESETS[0])
  const [presetVersion, setPresetVersion] = useState(0)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ text: string; error?: boolean }>()
  const result = useMemo(() => evaluateMaterialAudit(input), [input])
  const spec = result.spec
  const code = useMemo(() => generateMaterialAutoFixEditorCs(spec), [spec])
  const markdown = () => buildMaterialAuditMarkdown(spec, result)
  const limits = MATERIAL_AUDIT_LIMITS[spec.target]
  const fixes: [keyof MaterialAuditAutoFix, string][] = [
    ['clampTextureSize', `最大テクスチャサイズを ${limits.maxTextureSize} px に制限`],
    ['enableMipmaps', 'Mipmap を有効化'],
    ['compressTextures', '非圧縮テクスチャを圧縮'],
    ['enableInstancing', 'GPU Instancing を有効化'],
    ['stripUnusedKeywords', 'Shader に未宣言のキーワードを削除'],
  ]
  const riskClass = {
    low: 'text-success', moderate: 'text-warning', high: 'text-destructive',
  }[result.keywordVariantRisk]

  const scoreClass = result.score < 60 ? 'text-destructive' : result.score < 80 ? 'text-warning' : 'text-success'

  async function runAction(action: () => Promise<string | null | void>, success: string) {
    setBusy(true)
    setStatus(undefined)
    try {
      const saved = await action()
      if (saved !== null) setStatus({ text: success })
    } catch {
      setStatus({ text: 'コピーまたは保存に失敗しました。もう一度お試しください。', error: true })
    } finally {
      setBusy(false)
    }
  }

  return <section className="panel stack min-h-0 min-w-0 flex-1 overflow-y-auto p-3 pb-8" aria-labelledby={headingId}>
    <h3 id={headingId}>マテリアル・Shader 一括監査</h3>
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
      <div className="stack min-w-0 xl:col-span-7">
        <div className="row flex-wrap" role="group" aria-label="監査プリセット">
          {MATERIAL_AUDIT_PRESETS.map(preset => <button key={preset.id} type="button"
            className="max-w-full whitespace-normal aria-pressed:border-accent aria-pressed:text-accent"
            aria-pressed={input.profileName === preset.profileName} onClick={() => {
              setInput(preset)
              setPresetVersion(version => version + 1)
            }}>{preset.label}</button>)}
        </div>
        <div className="segmented max-w-full flex-wrap self-start" role="group" aria-label="監査ターゲット">
          {(Object.keys(MATERIAL_AUDIT_TARGET_LABELS) as MaterialAuditTarget[]).map(target =>
            <button key={target} type="button" aria-pressed={spec.target === target}
              onClick={() => setInput(current => current.target === target ? current : { ...current, target })}>
              {MATERIAL_AUDIT_TARGET_LABELS[target]}
            </button>)}
        </div>
        <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="field min-w-0">プロファイル名
            <input value={input.profileName} onChange={event => {
              const profileName = event.currentTarget.value
              setInput(current => ({ ...current, profileName }))
            }} />
          </label>
          <label className="field min-w-0">最大テクスチャサイズ (px)
            <select className="num w-full" value={spec.maxTextureSize} onChange={event => {
              const maxTextureSize = Number(event.currentTarget.value)
              setInput(current => ({ ...current, maxTextureSize }))
            }}>
              {MATERIAL_AUDIT_TEXTURE_SIZES.map(size => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
          {numberFields.map(field => <AuditNumberField key={`${field[0]}-${presetVersion}`} field={field} spec={spec}
            change={(key, value) => setInput(current => ({ ...current, [key]: value }))} />)}
        </div>

        <fieldset className={section}>
          <legend className="font-medium">Unity 自動修正の設定</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {fixes.map(([key, label]) => <label key={key} className="row">
              <input type="checkbox" checked={spec.autoFix[key]} onChange={event => {
                const checked = event.currentTarget.checked
                setInput(current => ({ ...current, autoFix: { ...current.autoFix, [key]: checked } }))
              }} />
              {label}
            </label>)}
          </div>
        </fieldset>
      </div>
      <div className="stack min-w-0 xl:col-span-5">
        <div className="grid gap-2">
          <h4>監査結果</h4>
          <dl className="grid grid-cols-2 gap-3">
            <div><dt className="text-muted-foreground">監査スコア</dt>
              <dd className={`num font-semibold ${scoreClass}`}>{result.score} / 100</dd></div>
            <div><dt className="text-muted-foreground">推定 VRAM</dt><dd className="num">{result.estimatedVramMb} MB</dd></div>
            <div><dt className="text-muted-foreground">推定 SetPass</dt><dd className="num">{result.estimatedSetPassCalls}</dd></div>
            <div><dt className="text-muted-foreground">バリアントリスク</dt>
              <dd className={riskClass}>{MATERIAL_AUDIT_RISK_LABELS[result.keywordVariantRisk]}</dd></div>
          </dl>
          <div className="stack !gap-2 rounded-[8px] border border-border bg-surface-0 p-3">
            <h4>修正後予測</h4>
            <dl className="grid grid-cols-1 gap-2.5 tabular-nums sm:grid-cols-3">
              <div className="stack !gap-0.5">
                <dt className="text-xs text-muted-foreground">スコア</dt>
                <dd className="num text-sm font-medium">{result.afterScore} / 100</dd>
              </div>
              <div className="stack !gap-0.5">
                <dt className="text-xs text-muted-foreground">VRAM</dt>
                <dd className="num text-sm font-medium">{result.afterVramMb} MB（{result.savedVramMb} MB 削減）</dd>
              </div>
              <div className="stack !gap-0.5">
                <dt className="text-xs text-muted-foreground">SetPass</dt>
                <dd className="num text-sm font-medium">{result.afterSetPassCalls}（{result.savedSetPassCalls} 削減）</dd>
              </div>
            </dl>
            <p className="text-xs text-muted-foreground">
              予算超過分のキーワードを整理でき、GPU Instancing が目標値に達すると仮定した推定値です。
            </p>
          </div>
          <h4>検出事項</h4>
          {result.findings.length ? <ul className="grid gap-2">
            {result.findings.map(finding => <li key={finding.id} className="rounded-[8px] border border-border p-2">
              <p className={`row items-start ${finding.severity === 'error' ? 'text-destructive' : 'text-warning'}`}>
                <TriangleAlert size={16} aria-hidden="true" className="shrink-0" />
                <strong>{finding.severity === 'error' ? '要対応' : '注意'}・{finding.title}</strong>
              </p>
              <p>{finding.message}</p>
              <p className="text-muted-foreground">{finding.recommendation}</p>
            </li>)}
          </ul> : <p className="row text-success"><Check size={16} aria-hidden="true" />問題は検出されませんでした。</p>}
        </div>

        <div className={section}>
          <div className="spread flex-wrap gap-2">
            <h4>Unity Editor C#</h4>
            <div className="row flex-wrap">
              <button type="button" disabled={busy} onClick={() =>
                void runAction(() => navigator.clipboard.writeText(code), 'C# をコピーしました')}>Copy C#</button>
              <button type="button" className="primary" disabled={busy} onClick={() =>
                void runAction(() => exportTextFile(scriptFilename, code), '.cs を保存しました')}>Export .cs</button>
              <button type="button" disabled={busy} onClick={() =>
                void runAction(() => navigator.clipboard.writeText(markdown()), 'Markdown をコピーしました')}>Copy Markdown</button>
              <button type="button" disabled={busy} onClick={() =>
                void runAction(() => exportTextFile(reportFilename, markdown()), '.md を保存しました')}>Export .md</button>
            </div>
          </div>
          <p className="text-muted-foreground">
            {scriptFilename} を Assets/Editor/ に配置し、VR Forge → Material &amp; Shader Batch Audit で監査してください。
          </p>
          <p role="status" className={status?.error ? 'text-destructive' : 'text-muted-foreground'}>
            {busy ? '処理中…' : status?.text}
          </p>
          <pre tabIndex={0} aria-label="生成 C# プレビュー"
            className="num max-h-80 min-w-0 overflow-auto rounded-[8px] border border-border bg-surface-0 p-3">
            <code>{code}</code>
          </pre>
        </div>
      </div>
    </div>
  </section>
}
