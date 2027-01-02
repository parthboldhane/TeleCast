import { ArrowLeft, Compass } from 'lucide-react'
import { Brand } from '../components/Brand'

export function NotFoundPage() {
  return <main className="home-shell status-page">
    <header className="home-header"><Brand /></header>
    <section className="status-card" aria-labelledby="not-found-title">
      <span className="status-icon"><Compass size={23} /></span>
      <span className="panel-kicker">404 · LOST BETWEEN SCREENS</span>
      <h1 id="not-found-title">This page isn’t here.</h1>
      <p>The link may be incomplete, or the page may have moved.</p>
      <a className="primary-button status-home-button" href="/"><ArrowLeft size={16} /> Back to home</a>
    </section>
<footer className="home-footer"><Brand compact /><span>Turning Distance into Togetherness.</span><span>© {new Date().getFullYear()} TELECAST</span></footer>
  </main>
}
