import { useRef, useState } from 'react'
import { Copy, Download, Plus } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  createPhysBoneChain, evaluatePhysBoneBudget, generatePhysBoneUnityBundle, normalizePhysBoneInput,
  PHYSBONE_COUNT_LIMITS, PHYSBONE_PARAMETER_LIMITS, PHYSBONE_PARTS, PHYSBONE_PRESETS, PHYSBONE_TARGET_RANKS,
  physBoneAssumption, physBoneStatus, type PhysBoneBudgetInput, type PhysBoneBudgetReport, type PhysBoneChain,
} from '@/core/vrchatPhysBoneBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', critical: 'error' } as const
const rankTones = { Excellent: 'ok', Good: 'ok', Medium: 'warn', Poor: 'warn', 'Very Poor': 'error' } as const
const actions = ['.unitypackage 保存', 'C# 保存', 'Markdown 保存', 'コピー'] as const
const countFields = { branchCount: '枝の数', bonesPerBranch: '枝あたりのボーン', colliderCount: '割当コライダー' }
const parameterFields = {
  pull: 'Pull', spring: 'Spring', stiffness: 'Stiffness', immobility: 'Immobile',
  gravity: 'Gravity', radius: 'Radius (m)', limitAngle: '角度制限 (°)',
}

function PhysBoneExport({ input, report }: { input: PhysBoneBudgetInput; report: PhysBoneBudgetReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generatePhysBoneUnityBundle(input, report)
  const file = files[preview]

  async function run(action: typeof actions[number]) {
    setBusy(action)
    try {
      if (action === 'コピー') return await copyCode(file.content)
      if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(input.avatarName, 'Avatar')
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder: 'Assets/VRForge/PhysBone/' + stem })
        if (await exportUnityPackage(stem + '_PhysBone.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
      } else {
        const selected = files[action === 'C# 保存' ? 0 : 1]
        if (await exportTextFile(selected.filename, selected.content)) toast(selected.filename + ' を保存しました')
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <p className="text-sm text-muted-foreground">Avatars SDK のある Unity でアバターのルートを選択し、
      VRForge / PhysBone の Apply を実行します。階層、末端、除外、コライダーの設定はレポートを参照してください。</p>
    <label className="field">プレビュー・コピー対象
      <select value={preview} onChange={e => setPreview(e.target.selectedIndex)}>
        {files.map((f, i) => <option key={f.filename} value={i}>{f.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {actions.map((action, i) => <button key={action} type="button" className={i === 0 ? 'primary' : ''}
        disabled={!!busy} onClick={() => void run(action)}>
        {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
        {busy === action ? action + '中' : action}
      </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

function ChainFields({ chain, normalized, rootProblem, update, remove }: {
  chain: PhysBoneChain
  normalized: PhysBoneChain
  rootProblem?: string
  update: (patch: Partial<PhysBoneChain>) => void
  remove: () => void
}) {
  function numberField(key: keyof typeof countFields | keyof typeof parameterFields, label: string,
    [min, max]: readonly [number, number], step: number) {
    return <label key={key} className="field min-w-0">{label}
      <input className="num" type="number" min={min} max={max} step={step}
        value={Number.isFinite(chain[key]) ? chain[key] : ''} onChange={e => update({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (chain[key] !== normalized[key]) update({ [key]: normalized[key] }) }} />
    </label>
  }

  return <fieldset className="min-w-0 rounded border bg-surface-0 p-3">
    <legend className="px-1 font-semibold [overflow-wrap:anywhere]">{chain.rootTransformName || chain.name}</legend>
    <div className="stack">
      <div className="spread flex-wrap gap-2">
        <label className="row"><input type="checkbox" checked={chain.enabled}
          onChange={e => update({ enabled: e.target.checked })} />有効</label>
        <button type="button" onClick={remove} aria-label={(chain.rootTransformName || chain.name) + ' を削除'}>削除</button>
      </div>
      <label className="field">部位
        <select value={chain.part} onChange={e => {
          const part = e.target.value as PhysBoneChain['part']
          update({ part, name: PHYSBONE_PARTS[part] })
        }}>
          {Object.entries(PHYSBONE_PARTS).map(([part, label]) => <option key={part} value={part}>{label}</option>)}
        </select>
      </label>
      <label className="field">Root Transform 名
        <input value={chain.rootTransformName} aria-invalid={rootProblem ? true : undefined}
          aria-describedby={rootProblem ? 'physbone-root-' + chain.id : undefined}
          onChange={e => update({ rootTransformName: e.target.value })} />
      </label>
      {rootProblem && <p className="text-sm text-destructive" id={'physbone-root-' + chain.id}>{rootProblem}</p>}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        {(Object.keys(countFields) as (keyof typeof countFields)[]).map(key =>
          numberField(key, countFields[key], PHYSBONE_COUNT_LIMITS[key], 1))}
      </div>
      <div className="row flex-wrap gap-3">
        <label className="row"><input type="checkbox" checked={chain.hasEndpointBone}
          onChange={e => update({ hasEndpointBone: e.target.checked })} />末端ボーンを追加</label>
        <label className="row"><input type="checkbox" checked={chain.ignoreRoot}
          onChange={e => update({ ignoreRoot: e.target.checked })} />ルートを除外</label>
      </div>
      <details>
        <summary className="cursor-pointer text-sm">物理パラメーター</summary>
        <div className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
          {(Object.keys(parameterFields) as (keyof typeof parameterFields)[]).map(key =>
            numberField(key, parameterFields[key], PHYSBONE_PARAMETER_LIMITS[key], key === 'limitAngle' ? 1 : 0.01))}
        </div>
      </details>
    </div>
  </fieldset>
}

export function PhysBoneBudgetPanel() {
  const [input, setInput] = useState<PhysBoneBudgetInput>(PHYSBONE_PRESETS[0])
  const [preset, setPreset] = useState(PHYSBONE_PRESETS[0].id)
  const nextChainId = useRef(1)
  const addButton = useRef<HTMLButtonElement>(null)
  const normalized = normalizePhysBoneInput(input)
  const report = evaluatePhysBoneBudget(normalized)
  const sharedRange = PHYSBONE_COUNT_LIMITS.sharedColliders
  const targetLabel = (input.targetPlatform === 'quest' ? 'Quest' : 'PC') + ' ' + input.targetRank
  const duplicateRoots = new Set<string>()
  const seenRoots = new Set<string>()
  for (const chain of input.chains) {
    if (seenRoots.has(chain.rootTransformName)) duplicateRoots.add(chain.rootTransformName)
    seenRoots.add(chain.rootTransformName)
  }

  function update(patch: Partial<PhysBoneBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, ...patch }))
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0">
      <div className="stack">
        <h2>アバターの PhysBone 設定</h2>
        <label className="field">プリセット
          <select value={preset} onChange={e => {
            const selected = PHYSBONE_PRESETS.find(p => p.id === e.target.value)
            if (selected) {
              setInput(selected)
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {PHYSBONE_PRESETS.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">アバター名
          <input value={input.avatarName} placeholder="Avatar" onChange={e => update({ avatarName: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="field min-w-0">対象機種
            <select value={input.targetPlatform} onChange={e => update({ targetPlatform: e.target.value === 'pc' ? 'pc' : 'quest' })}>
              <option value="quest">Quest</option>
              <option value="pc">PC</option>
            </select>
          </label>
          <label className="field min-w-0">目標ランク
            <select value={input.targetRank} onChange={e => update({ targetRank: PHYSBONE_TARGET_RANKS[e.target.selectedIndex] })}>
              {PHYSBONE_TARGET_RANKS.map(rank => <option key={rank}>{rank}</option>)}
            </select>
          </label>
        </div>
        <label className="field">
          <span className="spread">共有コライダー <span className="num tabular-nums">{input.sharedColliders} 個</span></span>
          <input type="range" min={sharedRange[0]} max={sharedRange[1]} step={1} value={input.sharedColliders}
            aria-label="共有コライダー" aria-valuetext={input.sharedColliders + ' 個'}
            onChange={e => update({ sharedColliders: e.target.valueAsNumber })} />
        </label>
        <div className="spread flex-wrap gap-2 border-t pt-3">
          <h3>チェーン</h3>
          <button ref={addButton} type="button" onClick={() => {
            const id = nextChainId.current++
            update({ chains: [...input.chains, createPhysBoneChain('custom-' + id, 'Accessory_Root_' + id)] })
          }}><Plus size={16} aria-hidden />チェーンを追加</button>
        </div>
        {!input.chains.length && <p className="text-sm text-muted-foreground">チェーンはありません。「チェーンを追加」で試算を始められます。</p>}
        {input.chains.map((chain, i) => <ChainFields key={chain.id} chain={chain} normalized={normalized.chains[i]}
          rootProblem={!chain.rootTransformName.trim() ? 'Unity で照合するルート名を入力してください。'
            : duplicateRoots.has(chain.rootTransformName) ? 'ルート名が重複しています。別の Transform 名を指定してください。' : undefined}
          update={patch => update({ chains: input.chains.map(c => c.id === chain.id ? { ...c, ...patch } : c) })}
          remove={() => {
            update({ chains: input.chains.filter(c => c.id !== chain.id) })
            addButton.current?.focus()
          }} />)}
      </div>
    </section>
    <section className="panel scroll pad min-w-0" aria-label="PhysBone 予算の評価" tabIndex={0}>
      <div className="stack">
        <div className="stack" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>PhysBone 評価</h2>
            <StatusIndicator tone={tones[report.status]}>{physBoneStatus[report.status]}</StatusIndicator>
          </div>
          <div className="row flex-wrap gap-2">
            <StatusIndicator tone={rankTones[report.pcRank]}>PC {report.pcRank}</StatusIndicator>
            <StatusIndicator tone={rankTones[report.questRank]}>Quest {report.questRank}</StatusIndicator>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">目標 {targetLabel} の上限</p>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {report.metrics.map(({ metric, label, value, targetLimit }) => {
            const over = value > targetLimit
            const utilization = targetLimit === 0 ? Number(over) : value / targetLimit
            const barColor = over ? 'bg-destructive' : utilization >= 0.85 ? 'bg-warning' : 'bg-success'
            const utilizationLabel = targetLimit === 0 && over ? '超過' : Math.round(utilization * 100) + '%'
            return <div key={metric} className="rounded border bg-surface-0 p-3">
              <dt className="spread gap-2 text-sm text-muted-foreground">
                <span>{label}</span>
                <span className="shrink-0 tabular-nums">{utilizationLabel}</span>
              </dt>
              <dd className="num tabular-nums">
                <span className="value">{value}</span> / {targetLimit}
                {over && <span className="ml-2 text-sm text-destructive">+{value - targetLimit} 超過</span>}
                <div className="mt-2 h-1.5 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
                  <div className={'h-full rounded ' + barColor}
                    style={{ width: Math.min(utilization, 1) * 100 + '%' }} />
                </div>
              </dd>
            </div>
          })}
        </dl>
        <h3>最適化の優先順</h3>
        {report.recommendations.length === 1
          ? <p className="rounded border bg-surface-0 p-3">{digits(report.recommendations[0])}</p>
          : <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(tip => <li key={tip}>{digits(tip)}</li>)}</ol>}
        <h3>チェーン別の内訳</h3>
        <div className="overflow-x-auto" role="region" aria-label="チェーン別の内訳" tabIndex={0}>
          <table aria-label="PhysBone チェーン別の内訳">
            <thead><tr>
              <th scope="col">ルート / 部位</th>
              <th scope="col" className="text-right">対象 Transform</th>
              <th scope="col" className="text-right">コライダー</th>
              <th scope="col" className="text-right">衝突判定</th>
            </tr></thead>
            <tbody>
              {report.perChainBreakdown.map(c => <tr key={c.id} className={c.enabled ? undefined : 'text-muted-foreground'}>
                <th scope="row" className="[overflow-wrap:anywhere]">
                  <span className="block text-foreground">{c.rootTransformName || '未設定'}</span>
                  <span className="text-sm">{PHYSBONE_PARTS[c.part]}{c.enabled ? '' : ' · 無効'}</span>
                </th>
                <td className="num text-right tabular-nums">{c.affectedTransforms}</td>
                <td className="num text-right tabular-nums">{c.effectiveColliderCount}</td>
                <td className="num text-right tabular-nums">{c.collisionChecks}</td>
              </tr>)}
              {!report.perChainBreakdown.length && <tr><td colSpan={4}>チェーンはありません。</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground">{physBoneAssumption} アバター全体のランクは SDK で確認してください。</p>
        <PhysBoneExport input={normalized} report={report} />
      </div>
    </section>
  </div>
}
