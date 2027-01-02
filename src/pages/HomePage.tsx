import { useState } from 'react'
import { ArrowUpRight, Clapperboard, Pencil, Sparkles } from 'lucide-react'
import { Brand } from '../components/Brand'
import { FeatureCard } from '../components/FeatureCard'
import { FilmStripGreeting } from '../components/FilmStripGreeting'
import { JoinRoomDialog } from '../components/JoinRoomDialog'
import { CreateRoomDialog } from '../components/CreateRoomDialog'
import type { RoomCapacity } from '../types/rooms'
import { TheatreBackdrop } from '../components/TheatreBackdrop'

type HomePageProps = {
  nickname: string
  busy: boolean
  error: string
  inviteCode: string
  onEditNickname: () => void
  onLogout: () => void
  onCreateRoom: (capacity: RoomCapacity) => Promise<boolean>
  onJoinRoom: (code: string) => Promise<boolean>
  onRetryInvite: () => void
  onClearError: () => void
}

export function HomePage({ nickname, busy, error, inviteCode, onEditNickname, onLogout, onCreateRoom, onJoinRoom, onRetryInvite, onClearError }: HomePageProps) {
  const [joinDialogOpen, setJoinDialogOpen] = useState(false)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)

  return (
    <main className="home-shell home-theatre">
      <TheatreBackdrop />
      <header className="home-header">
        <Brand />
        <div className="profile-actions">
          <button className="profile-button" type="button" onClick={onEditNickname}>
            <span className="avatar" aria-hidden="true">{nickname.charAt(0).toUpperCase()}</span>
            <span className="profile-name">{nickname}</span>
            <Pencil size={14} aria-hidden="true" />
            <span className="sr-only">Edit nickname</span>
          </button>
          <button className="logout-button" type="button" onClick={onLogout}>Log out</button>
        </div>
      </header>
      <section className="home-content" aria-labelledby="home-title">
        <div className="home-greeting">
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR SHARED SCREEN STARTS HERE</div>
          <FilmStripGreeting nickname={nickname} />
          <p>There’s always room for one more on the couch.</p>
        </div>
        <div className="home-divider"><span /><Clapperboard size={17} /><span /></div>
        <div className="section-heading">
          <div><span className="panel-kicker">MAKE IT A MOVIE NIGHT</span><h2>Get everyone together</h2></div>
          <div className="next-up"><Sparkles size={15} /> Your next favorite ritual</div>
        </div>
        {error && <div className="home-error" role="alert"><span>{error}</span>{inviteCode && <button type="button" disabled={busy} onClick={onRetryInvite}>Retry invite</button>}<button type="button" onClick={onClearError}>Dismiss</button></div>}
        <div className="feature-grid">
          <FeatureCard kind="create" title="Create a room" description="Start a watch party and bring your favorite people along." disabled={busy} onClick={() => { onClearError(); setCreateDialogOpen(true) }} />
          <FeatureCard kind="join" title="Join a room" description="Have an invite code? We’ll find your friend’s room." disabled={busy} onClick={() => { onClearError(); setJoinDialogOpen(true) }} />
        </div>
        <p className="coming-note"><ArrowUpRight size={15} /> Room codes keep your movie night between friends.</p>
      </section>
      <CreateRoomDialog open={createDialogOpen} busy={busy} error={error} onClose={() => setCreateDialogOpen(false)} onCreate={onCreateRoom} />
      <JoinRoomDialog open={joinDialogOpen} busy={busy} error={error} onClose={() => setJoinDialogOpen(false)} onJoin={onJoinRoom} />
<footer className="home-footer"><Brand compact /><span>Turning Distance into Togetherness.</span><span>© {new Date().getFullYear()} TELECAST</span></footer>
    </main>
  )
}
