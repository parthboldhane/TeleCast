import { useState, type FormEvent } from 'react'
import { ArrowRight, Clapperboard, ShieldCheck } from 'lucide-react'
import { Brand } from '../components/Brand'
import { NICKNAME_MAX_LENGTH } from '../hooks/useNickname'

type WelcomePageProps = {
  initialNickname: string
  isEditing?: boolean
  onCancel?: () => void
  onContinue: (nickname: string) => void
}

export function WelcomePage({ initialNickname, isEditing = false, onCancel, onContinue }: WelcomePageProps) {
  const [nickname, setNickname] = useState(initialNickname)
  const [error, setError] = useState('')

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedNickname = nickname.trim()
    if (!trimmedNickname) {
      setError('Enter a nickname to continue.')
      return
    }
    onContinue(trimmedNickname)
  }

  return (
    <main className="welcome-shell">
      <header className="site-header"><Brand /></header>
      <section className="welcome-layout" aria-labelledby="welcome-title">
        <div className="welcome-copy">
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR FRONT ROW, TOGETHER</div>
          <h1 id="welcome-title">Good stories<br />are better <span>shared.</span></h1>
          <p className="welcome-description">Settle in with your people, wherever they are. Your next movie night starts here.</p>
          <div className="welcome-note"><Clapperboard size={17} /> A little closer, even from far away.</div>
        </div>

        <div className="nickname-panel">
          <div className="panel-kicker">LET’S GET ACQUAINTED</div>
          <h2>{isEditing ? 'Change your name' : 'What should we call you?'}</h2>
          <p className="panel-description">Choose a nickname your friends will recognize.</p>
          <form onSubmit={handleSubmit} noValidate>
            <label htmlFor="nickname">Your nickname</label>
            <input
              id="nickname"
              name="nickname"
              type="text"
              autoComplete="nickname"
              autoFocus
      maxLength={NICKNAME_MAX_LENGTH}
              placeholder="e.g. Alex"
              value={nickname}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'nickname-error' : 'nickname-hint'}
              onChange={(event) => {
                setNickname(event.target.value)
                if (error) setError('')
              }}
            />
            {error ? <p className="form-error" id="nickname-error" role="alert">{error}</p> : <p className="input-hint" id="nickname-hint">Just a name. No account needed.</p>}
            <button className="primary-button" type="submit">{isEditing ? 'Save nickname' : 'Continue'}<ArrowRight size={17} /></button>
            {isEditing && onCancel && <button className="cancel-button" type="button" onClick={onCancel}>Cancel</button>}
          </form>
          <div className="privacy-note"><ShieldCheck size={15} /> Your name stays on this device.</div>
        </div>
      </section>
      <footer className="welcome-footer"><span>MADE FOR THE MOVIE NIGHTS YOU MISS</span><span>© 2026 TELECAST</span></footer>
    </main>
  )
}
