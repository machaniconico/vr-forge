import { useId, useState } from 'react'
import { Copy, Download, Save } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { engines, type Engine } from '@/core/actionMap'
import {
  generateXrCiBundle, normalizeXrCi, XR_CI_PRESETS, xrLimits, xrRates,
  xrRegressionDefaults, xrRegressionLimits, xrTargets, type XrCiInput,
} from '@/core/xrCiGenerator'
import { exportProjectZip, exportTextFile } from '@/lib/tauriBridge'
import { CodeHighlight } from './CodeHighlight'

export function XrCiBuilderPanel() {
  const [input, setInput] = useState(XR_CI_PRESETS[0].input)
  const [index, select] = useState(0)
  const [busy, setBusy] = useState(false)
  const regressionId = useId()
  const config = normalizeXrCi(input)
  const files = generateXrCiBundle(input)
  const activeIndex = Math.min(index, files.length - 1)
  const file = files[activeIndex]
  const usesApk = input.target === 'quest' && input.engine !== 'webxr'
  const frame = 1000 / config.targetHz
  const margin = frame - config.maxGpuMs
  const update = (patch: Partial<XrCiInput>) => setInput(current => ({ ...current, ...patch }))

  async function save(zip: boolean) {
    if (busy) return
    setBusy(true)
    try {
      const result = zip
        ? await exportProjectZip(config.projectName + '_xr_ci', files.map(({ filename, content }) => ({ relativePath: filename, content })))
        : await exportTextFile(file.filename.split('/').pop()!, file.content)
      if (result) toast(zip ? files.length + ' ファイルを ZIP に保存しました' : file.filename + ' を保存しました')
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }

  function budget(key: keyof typeof xrLimits, label: string) {
    const [min, max] = xrLimits[key]
    const disabled = key === 'maxApkMb' && !usesApk
    const invalid = !disabled && input[key] !== config[key]
    return <label className="field flex-1">{label}
      <input className="num" type="number" disabled={disabled} min={min} max={max} step={key === 'maxGpuMs' ? 0.1 : 1}
        value={Number.isFinite(input[key]) ? input[key] : ''} aria-invalid={invalid}
        onChange={e => update({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (invalid) update({ [key]: config[key] }) }} />
      {invalid && <span className="text-warning">{digits(`${min}〜${max} の範囲で ${config[key]} を適用`)}</span>}
    </label>
  }

  function regression(key: keyof typeof xrRegressionLimits, label: string) {
    const [min, max] = xrRegressionLimits[key]
    const value = input[key] ?? xrRegressionDefaults[key]
    const applied = config[key] ?? xrRegressionDefaults[key]
    const invalid = value !== applied
    const id = `${regressionId}-${key}`
    return <div className="field flex min-w-0 flex-1 self-stretch">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="num" type="number" min={min} max={max} step="any"
        value={Number.isFinite(value) ? value : ''} aria-invalid={invalid}
        aria-describedby={invalid ? id + '-hint' : undefined}
        onChange={e => update({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (invalid) update({ [key]: applied }) }} />
      {invalid && <span id={id + '-hint'} className="text-warning">{digits(`${min}〜${max} の範囲で ${applied} を適用`)}</span>}
    </div>
  }

  return <div className="split studio-code">
    <aside className="panel scroll pad">
      <div className="stack">
        <label className="field">プリセット
          <select value={XR_CI_PRESETS.findIndex(p => p.input === input)}
            onChange={e => setInput(XR_CI_PRESETS[Number(e.target.value)].input)}>
            <option disabled value={-1}>カスタム</option>
            {XR_CI_PRESETS.map(({ label }, i) => <option key={label} value={i}>{label}</option>)}
          </select>
        </label>
        <label className="field">プロジェクト名
          <input maxLength={96} value={input.projectName} onChange={e => update({ projectName: e.target.value })} />
          {input.projectName !== config.projectName && <span className="num break-all">出力名 {config.projectName}</span>}
        </label>
        <label className="field">エンジン
          <select value={input.engine} onChange={e => update({ engine: e.target.value as Engine })}>
            {Object.entries(engines).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <div className="row">
          <label className="field flex-1">ターゲット
            <select value={input.target} onChange={e => update({ target: e.target.value as XrCiInput['target'] })}>
              {Object.entries(xrTargets).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <label className="field flex-1">目標 Hz
            <select className="num" value={input.targetHz} onChange={e => update({ targetHz: Number(e.target.value) as XrCiInput['targetHz'] })}>
              {xrRates.map(rate => <option key={rate}>{rate}</option>)}
            </select>
          </label>
        </div>
        <div className="row">
          {budget('maxGpuMs', 'GPU 上限 (ms)')}
          {budget('maxVramMb', 'VRAM 上限 (MB)')}
        </div>
        <fieldset disabled={!usesApk} className="stack border-t pt-3">
          <legend>Quest 専用</legend>
          {budget('maxApkMb', 'APK 上限 (MB)')}
          <label className="row"><input type="checkbox" checked={input.requireArm64}
            onChange={e => update({ requireArm64: e.target.checked })} />ARM64 必須</label>
          <label className="row"><input type="checkbox" checked={input.disallowArmv7}
            onChange={e => update({ disallowArmv7: e.target.checked })} />ARMv7 禁止</label>
        </fieldset>
        <fieldset className="stack border-t pt-3">
          <legend>ベンチマーク回帰ゲート</legend>
          <label className="row"><input type="checkbox" checked={input.enableRegressionGate === true}
            onChange={e => update({ enableRegressionGate: e.target.checked })} />回帰比較を有効化</label>
          {input.enableRegressionGate === true && <>
            <div className="row">
              {regression('maxGpuRegressionPct', 'GPU 悪化上限 (%)')}
              {regression('maxVramRegressionMb', 'VRAM 増加上限 (MB)')}
            </div>
            {regression('maxFpsDropPct', 'FPS 低下上限 (%)')}
            <label className="row"><input type="checkbox" checked={input.writeStepSummary !== false}
              onChange={e => update({ writeStepSummary: e.target.checked })} />GitHub Actions Step Summary に出力</label>
          </>}
        </fieldset>
        <label className="row border-t pt-3"><input type="checkbox" checked={input.runHeadlessTests}
          onChange={e => update({ runHeadlessTests: e.target.checked })} />ヘッドレステストを実行</label>
      </div>
    </aside>
    <section className="panel column gap-3 p-4 overflow-auto xr-ci-output">
      <div className="spread flex-wrap" role="status">
        <h2>ゲート条件</h2>
        <StatusIndicator tone={margin < 0 ? 'warn' : 'ok'}>
          {digits(`GPU ${Math.abs(margin).toFixed(2)} ms ${margin < 0 ? '超過' : '余裕'}`)}
        </StatusIndicator>
      </div>
      <p>{digits(`${config.targetHz} fps 以上 · 1 フレーム ${frame.toFixed(2)} ms · GPU ≤ ${config.maxGpuMs} ms · VRAM ≤ ${config.maxVramMb} MB`
        + (usesApk ? ` · APK ≤ ${config.maxApkMb} MB` : '')
        + (config.enableRegressionGate
          ? ` · 回帰上限 GPU +${config.maxGpuRegressionPct}% / VRAM +${config.maxVramRegressionMb} MB / FPS -${config.maxFpsDropPct}%`
          : ''))}</p>
      <p className="text-muted-foreground break-words">
        判定前に artifacts/metrics.json（gpuMs, vramMb, fps）{usesApk && '、artifacts/app.apk'}
        {config.enableRegressionGate && '、基準計測値を記録した artifacts/baseline.json'} を用意してください。
        {input.runHeadlessTests && input.engine !== 'webxr' && 'テストにはエンジンを導入した隔離済みの使い捨て Linux ランナーを使用してください。'}
      </p>
      <div className="row flex-wrap border-t pt-3" role="group" aria-label="生成ファイル">
        {files.map(({ filename }, i) => <button className="num" key={filename} title={filename}
          aria-pressed={activeIndex === i} onClick={() => select(i)}>{filename.split('/').pop()}</button>)}
      </div>
      <h3 className="num break-all">{file.filename}</h3>
      <CodeHighlight key={file.filename} code={file.content} language={file.language} label={file.filename} />
      <div className="actions">
        {busy && <span role="status">保存中</span>}
        <button onClick={() => void copyCode(file.content)}><Copy />コピー</button>
        <button disabled={busy} onClick={() => void save(false)}><Save />ファイル保存</button>
        <button disabled={busy} className="primary" onClick={() => void save(true)}><Download />ZIP 保存</button>
      </div>
    </section>
  </div>
}
