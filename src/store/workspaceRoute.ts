import { WORKSPACES } from '@/data/catalog'
import type { WorkspaceTab } from '@/data/curriculum'

export function tabFromHash(hash: string): WorkspaceTab {
  return WORKSPACES.find(({ id }) => hash === '#' + id)?.id ?? 'dashboard'
}

export function initialWorkspaceTab(): WorkspaceTab {
  return typeof window === 'undefined' ? 'dashboard' : tabFromHash(window.location.hash)
}

export function pushWorkspaceTab(tab: WorkspaceTab) {
  if (typeof window === 'undefined') return
  const hash = '#' + tab
  if (window.location.hash !== hash) window.history.pushState(null, '', hash)
}

export function listenWorkspaceHistory(select: (tab: WorkspaceTab) => void) {
  if (typeof window === 'undefined') return
  const sync = () => select(initialWorkspaceTab())
  window.addEventListener('popstate', sync)
  window.addEventListener('hashchange', sync)
  sync()
  return () => {
    window.removeEventListener('popstate', sync)
    window.removeEventListener('hashchange', sync)
  }
}
