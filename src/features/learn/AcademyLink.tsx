import { ArrowRight } from 'lucide-react'
import { app, digits, focusWorkspaceTarget } from '@/components/ui/common'
import { workspaceName } from '@/data/catalog'
import type { DeepLink } from '@/data/curriculum'

export function AcademyLink({ link, label, onNavigate }: { link: DeepLink; label?: string; onNavigate?: () => void }) {
  return (
    <button
      className="link"
      onClick={() => {
        onNavigate?.()
        app().openDeepLink(link)
        // 移動でこのボタンはアンマウントされるので、フォーカスを body に落とさず移動先へ渡す
        focusWorkspaceTarget()
      }}
    >
      {label ?? <span>{digits(workspaceName(link.targetTab))} を開く</span>}
      <ArrowRight aria-hidden />
    </button>
  )
}
