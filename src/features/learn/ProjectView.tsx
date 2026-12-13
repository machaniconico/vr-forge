import { useState } from 'react'
import { ArrowRight, Check } from 'lucide-react'
import { app, digits } from '@/components/ui/common'
import { PROJECTS } from '@/data/projects'
import { workspaceName } from '@/data/catalog'
import { useAppStore } from '@/store/useAppStore'

export function ProjectView() {
  const completed = useAppStore((s) => s.completedProjectIds)
  const active = useAppStore((s) => s.activeProjectId)
  const [id, select] = useState(() => app().deepLinkPayload?.presetParams.project ?? active ?? PROJECTS[0].id)
  const project = PROJECTS.find((item) => item.id === id) ?? PROJECTS[0]
  const sections = [
    ['要件', project.requirements], ['初期条件', project.initialConditions],
    ['合格条件', project.acceptanceCriteria], ['面接想定質問', project.interviewQuestions],
  ] as const
  const done = completed.includes(project.id)
  return (
    <div className="academy-layout">
      <aside className="panel scroll p-2 min-w-0" aria-label="実践課題一覧">
        <p className="px-2 py-2" role="status">{digits(PROJECTS.filter((item) => completed.includes(item.id)).length + ' / ' + PROJECTS.length + ' 件完了')}</p>
        {PROJECTS.map((item) => (
          <button key={item.id} className="list" aria-current={item.id === project.id} onClick={() => select(item.id)}>
            {item.title}
            {completed.includes(item.id) && <Check className="ml-auto text-success" aria-label="完了" />}
          </button>
        ))}
      </aside>
      <div className="panel scroll" key={project.id}>
        <article className="reading academy-article">
          <h2 className="academy-title">{project.title}</h2>
          {sections.slice(0, 2).map(([title, items]) => <ProjectSection key={title} title={title} items={items} />)}
          <section className="academy-section">
            <h3>実施手順</h3>
            <ol className="academy-steps">
              {project.steps.map((step) => (
                <li key={step.link.targetTab}>
                  <button className="list academy-step" onClick={() => {
                    app().setActiveProject(project.id)
                    const artifactId = app().activeProjectArtifactId
                    const linkedArtifact = artifactId && app().artifacts.find((item) => item.id === artifactId)
                    app().openDeepLink(step.link.targetTab === 'portfolio' && linkedArtifact
                      ? { ...step.link, presetParams: { ...step.link.presetParams, artifactId: linkedArtifact.id } }
                      : step.link)
                  }}>
                    <span>{step.label}</span>
                    <small>{workspaceName(step.link.targetTab)}</small>
                    <ArrowRight aria-hidden />
                  </button>
                </li>
              ))}
            </ol>
          </section>
          {sections.slice(2).map(([title, items]) => <ProjectSection key={title} title={title} items={items} />)}
          <label className="academy-choice self-start">
            <input type="checkbox" checked={done} onChange={(e) => app().setProjectCompleted(project.id, e.currentTarget.checked)} />
            合格条件を確認し、課題を完了にする
          </label>
        </article>
      </div>
    </div>
  )
}

function ProjectSection({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <section className="academy-section">
      <h3>{title}</h3>
      <ul className="academy-list">{items.map((item) => <li key={item}>{digits(item)}</li>)}</ul>
    </section>
  )
}
