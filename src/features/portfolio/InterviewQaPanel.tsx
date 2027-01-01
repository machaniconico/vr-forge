import { useEffect, useMemo, useState } from 'react'
import { Bot, Copy, Download, TriangleAlert } from 'lucide-react'
import { app, hub } from '@/components/ui/common'
import { normalizeDashes } from '@/core/content'
import { errorMessage } from '@/core/display'
import {
  portfolioThemes,
  type Benchmark,
  type PortfolioArtifact,
  type PortfolioTheme,
} from '@/core/portfolioBuilder'
import {
  buildInterviewQaMarkdown,
  buildInterviewWalkthrough,
  type InterviewWalkthrough,
} from '@/core/portfolioInterviewQa'
import { exportTextFile } from '@/lib/tauriBridge'

const roleOrder: readonly PortfolioTheme[] = ['graphics', 'client', 'techart']

function buildAiPrompt(artifact: PortfolioArtifact, walkthrough: InterviewWalkthrough) {
  return normalizeDashes([
    '以下の面接 Q&A の回答ドラフトを、作品の事実と登録済みの数値だけを使って磨いてください。数値や実績を新しく作らないでください。',
    `職種: ${walkthrough.roleLabel}`,
    `作品: ${artifact.title}`,
    ...walkthrough.items.flatMap((item) => [
      `Q. ${item.question}`,
      `回答ドラフト: ${item.answerDraft}`,
      `深掘り: ${item.followUp}`,
    ]),
  ].join('\n'))
}

export function InterviewQaPanel({
  artifact,
  theme,
  benchmarks,
}: {
  artifact: PortfolioArtifact
  theme: PortfolioTheme
  benchmarks: readonly Benchmark[]
}) {
  const [role, setRole] = useState<PortfolioTheme>(theme)
  const [view, setView] = useState<'qa' | 'pitch'>('qa')
  const [busy, setBusy] = useState<'copy' | 'export' | ''>('')

  useEffect(() => {
    setRole(theme)
  }, [theme])

  const walkthrough = useMemo(
    () => buildInterviewWalkthrough(artifact, role, benchmarks),
    [artifact, role, benchmarks],
  )
  const markdown = useMemo(
    () => buildInterviewQaMarkdown(artifact, walkthrough),
    [artifact, walkthrough],
  )

  async function copyMarkdown() {
    setBusy('copy')
    try {
      await navigator.clipboard.writeText(markdown)
      app().pushToast({ level: 'success', message: '面接 Q&A の Markdown をコピーしました' })
    } catch (error) {
      app().pushToast({ level: 'error', message: errorMessage(error, 'Markdown をコピーできませんでした') })
    } finally {
      setBusy('')
    }
  }

  async function exportMarkdown() {
    setBusy('export')
    try {
      const path = await exportTextFile('interview-qa.md', markdown)
      if (path) app().pushToast({ level: 'success', message: `${path} を書き出しました` })
    } catch (error) {
      app().pushToast({ level: 'error', message: errorMessage(error, 'Markdown を書き出せませんでした') })
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="stack py-3">
      <div className="spread flex-wrap gap-2">
        <div className="segmented" role="group" aria-label="職種別の深掘り視点">
          {roleOrder.map((key) => (
            <button type="button" key={key} aria-pressed={role === key} onClick={() => setRole(key)}>
              {portfolioThemes[key]}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="面接資料の表示切替">
          <button type="button" aria-pressed={view === 'qa'} onClick={() => setView('qa')}>
            想定 Q&A
          </button>
          <button type="button" aria-pressed={view === 'pitch'} onClick={() => setView('pitch')}>
            口頭ピッチ (1分 / 3分)
          </button>
        </div>
      </div>

      <aside className="border rounded-[8px] p-3 text-xs text-muted-foreground stack gap-1">
        <strong>職種別の補足ポイント</strong>
        <p>{walkthrough.roleCoaching}</p>
      </aside>

      <div className="row flex-wrap">
        <button type="button" disabled={!!busy} onClick={() => void copyMarkdown()}>
          <Copy size={14} aria-hidden="true" />
          {busy === 'copy' ? 'コピー中' : 'Markdown をコピー'}
        </button>
        <button type="button" disabled={!!busy} onClick={() => void exportMarkdown()}>
          <Download size={14} aria-hidden="true" />
          {busy === 'export' ? '書き出し中' : '.md を書き出し'}
        </button>
        <button
          type="button"
          onClick={() => hub(buildAiPrompt(artifact, walkthrough))}
        >
          <Bot size={14} aria-hidden="true" />
          AI で回答を磨く
        </button>
      </div>

      {walkthrough.missingPrompts.length > 0 && (
        <div className="border rounded-[8px] p-3 text-xs text-warning stack gap-1" role="status">
          <strong className="row">
            <TriangleAlert size={14} aria-hidden="true" />
            入力が足りない項目があります
          </strong>
          <ul className="list-disc ps-4">
            {walkthrough.missingPrompts.map((prompt) => (
              <li key={prompt}>{prompt}</li>
            ))}
          </ul>
        </div>
      )}

      {view === 'qa' ? (
        <div className="stack">
          {walkthrough.items.map((item) => (
            <article key={item.id} className="border rounded-[8px] p-3 stack gap-2">
              <div className="spread flex-wrap gap-2">
                <h3 className="text-sm">{item.question}</h3>
                <span className="text-xs text-muted-foreground">{item.category}</span>
              </div>
              <p className="text-xs text-muted-foreground">意図: {item.intent}</p>
              <p className="text-sm whitespace-pre-wrap">回答ドラフト: {item.answerDraft}</p>
              <p className="text-xs text-muted-foreground">深掘り: {item.followUp}</p>
            </article>
          ))}
        </div>
      ) : (
        <div className="stack">
          <section className="stack gap-1">
            <h3 className="text-sm">1 分ピッチ</h3>
            <p className="text-sm whitespace-pre-wrap">{walkthrough.pitch1Min}</p>
          </section>
          <section className="stack gap-1">
            <h3 className="text-sm">3 分ウォークスルー</h3>
            <p className="text-sm whitespace-pre-wrap">{walkthrough.pitch3Min}</p>
          </section>
        </div>
      )}
    </div>
  )
}
