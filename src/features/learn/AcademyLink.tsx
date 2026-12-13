import { ArrowRight } from 'lucide-react'
import { app, digits } from '@/components/ui/common'
import { workspaceName } from '@/data/catalog'
import type { DeepLink } from '@/data/curriculum'

export function AcademyLink({ link, label }: { link: DeepLink; label?: string }) {
  return (
    <button className="link" onClick={() => app().openDeepLink(link)}>
      {label ?? `${digits(workspaceName(link.targetTab))} を開く`}
      <ArrowRight aria-hidden />
    </button>
  )
}
