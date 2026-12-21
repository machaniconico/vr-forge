import { GLOSSARY_LEVEL_LABELS, type GlossaryLevel } from '@/data/glossary'
import { digits } from './common'

const levels = Object.keys(GLOSSARY_LEVEL_LABELS) as GlossaryLevel[]

export function LevelBadge({ level }: { level: GlossaryLevel }) {
  return <span className="level-badge">{GLOSSARY_LEVEL_LABELS[level]}</span>
}

export function LevelFilter({ value, change }: { value?: GlossaryLevel; change: (level?: GlossaryLevel) => void }) {
  return (
    <div role="group" aria-label="難易度" className="level-filter">
      {[undefined, ...levels].map((level) => (
        <button key={level ?? 'all'} aria-pressed={value === level} onClick={() => change(level)}>
          {level ? GLOSSARY_LEVEL_LABELS[level] : 'すべて'}
        </button>
      ))}
    </div>
  )
}

export function PlainSummary({ text }: { text: string }) {
  return (
    <section className="plain-summary">
      <h3>ひとこと解説</h3>
      <p>{digits(text)}</p>
    </section>
  )
}
