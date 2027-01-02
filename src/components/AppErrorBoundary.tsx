import { Component, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { Brand } from './Brand'

type AppErrorBoundaryProps = { children: ReactNode }
type AppErrorBoundaryState = { failed: boolean }

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { failed: false }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { failed: true }
  }

  render() {
    if (this.state.failed) return <main className="home-shell status-page">
      <header className="home-header"><Brand /></header>
      <section className="status-card" aria-labelledby="app-error-title" role="alert">
        <span className="status-icon"><RefreshCw size={22} /></span>
        <span className="panel-kicker">A QUICK RESET</span>
        <h1 id="app-error-title">Something went wrong.</h1>
        <p>TeleCast hit a snag. Reload the page to get back to your room.</p>
        <button className="primary-button" type="button" onClick={() => window.location.reload()}><RefreshCw size={16} /> Reload TeleCast</button>
      </section>
<footer className="home-footer"><Brand compact /><span>Turning Distance into Togetherness.</span><span>© {new Date().getFullYear()} TELECAST</span></footer>
    </main>
    return this.props.children
  }
}
