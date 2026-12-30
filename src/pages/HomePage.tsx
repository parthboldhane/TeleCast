import { ArrowUpRight, Clapperboard, Pencil, Sparkles } from 'lucide-react'
import { Brand } from '../components/Brand'
import { FeatureCard } from '../components/FeatureCard'

type HomePageProps = { nickname: string; onEditNickname: () => void }

export function HomePage({ nickname, onEditNickname }: HomePageProps) {
  return (
    <main className="home-shell">
      <header className="home-header">
        <Brand />
        <button className="profile-button" type="button" onClick={onEditNickname}>
          <span className="avatar" aria-hidden="true">{nickname.charAt(0).toUpperCase()}</span>
          <span className="profile-name">{nickname}</span>
          <Pencil size={14} aria-hidden="true" />
          <span className="sr-only">Edit nickname</span>
        </button>
      </header>
      <section className="home-content" aria-labelledby="home-title">
        <div className="home-greeting">
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR SHARED SCREEN STARTS HERE</div>
          <h1 id="home-title">Hey, {nickname}<span className="greeting-period">.</span></h1>
          <p>There’s always room for one more on the couch.</p>
        </div>
        <div className="home-divider"><span /><Clapperboard size={17} /><span /></div>
        <div className="section-heading">
          <div><span className="panel-kicker">MAKE IT A MOVIE NIGHT</span><h2>Get everyone together</h2></div>
          <div className="next-up"><Sparkles size={15} /> Your next favorite ritual</div>
        </div>
        <div className="feature-grid">
          <FeatureCard kind="create" title="Create a room" description="Start a watch party and bring your favorite people along." />
          <FeatureCard kind="join" title="Join a room" description="Have an invite? There’ll soon be a seat waiting for you." />
        </div>
        <p className="coming-note"><ArrowUpRight size={15} /> Watch parties are on their way. We’re getting the popcorn ready.</p>
      </section>
      <footer className="home-footer"><Brand compact /><span>Turning Distance into Togetherness.</span><span>© 2026 TELECAST</span></footer>
    </main>
  )
}
