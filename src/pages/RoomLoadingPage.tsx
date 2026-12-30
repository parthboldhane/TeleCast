import { RefreshCw } from 'lucide-react'
import { Brand } from '../components/Brand'
import { Skeleton } from '../components/Skeleton'

type RoomLoadingPageProps = { label: string; error?: string; onRetry?: () => void }

export function RoomLoadingPage({ label, error, onRetry }: RoomLoadingPageProps) {
  return <main className="home-shell room-shell room-app room-loading-page" aria-busy="true" aria-label={label}>
    <header className="room-topbar"><Brand compact /><div className="room-topbar-info"><span className="loading-label"><Skeleton className="loading-dot" />{label}</span></div></header>
    {error && <div className="loading-error" role="alert"><span>{error}</span>{onRetry && <button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button>}</div>}
    <div className="room-workspace">
      <section className="room-stage-column" aria-label="Loading room">
        <div className="room-media-stage skeleton-media-stage">
          <div className="skeleton-media-copy"><Skeleton className="skeleton-kicker" /><Skeleton className="skeleton-title" /><Skeleton className="skeleton-line" /></div>
          <div className="skeleton-player"><Skeleton className="skeleton-player-line" /><Skeleton className="skeleton-player-line short" /></div>
        </div>
        <div className="room-toolbar skeleton-toolbar"><Skeleton className="skeleton-control" /><Skeleton className="skeleton-control" /><Skeleton className="skeleton-control" /><Skeleton className="skeleton-control wide" /><Skeleton className="skeleton-control" /></div>
      </section>
      <aside className="room-side-panel skeleton-side-panel" aria-label="Loading chat and queue">
        <div className="skeleton-call-row"><Skeleton className="skeleton-call-tile" /><Skeleton className="skeleton-call-tile" /></div>
        <div className="skeleton-tab-row"><Skeleton className="skeleton-tab" /><Skeleton className="skeleton-tab" /></div>
        <div className="skeleton-message-list"><Skeleton className="skeleton-message" /><Skeleton className="skeleton-message right" /><Skeleton className="skeleton-message" /></div>
        <Skeleton className="skeleton-compose" />
      </aside>
    </div>
  </main>
}
