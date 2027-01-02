import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Clapperboard, ShieldCheck } from 'lucide-react'
import { Brand } from '../components/Brand'
import { MovieBackdrop } from '../components/MovieBackdrop'
import { NICKNAME_MAX_LENGTH } from '../hooks/useNickname'

type WelcomePageProps = {
  initialNickname: string
  isEditing?: boolean
  onCancel?: () => void
  onContinue: (nickname: string) => void
}

type WelcomeView = 'hero' | 'nickname'

export function WelcomePage({ initialNickname, isEditing = false, onCancel, onContinue }: WelcomePageProps) {
  const [nickname, setNickname] = useState(initialNickname)
  const [error, setError] = useState('')
  const [view, setView] = useState<WelcomeView>(isEditing ? 'nickname' : 'hero')
  const [introRevealed, setIntroRevealed] = useState(isEditing)
  const startButtonRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const hasInteractedRef = useRef(false)
  const isNicknameOpen = view === 'nickname'

  const handleIntroComplete = useCallback(() => {
    setIntroRevealed(true)
  }, [])

  // Safety fallback in case a tab stays backgrounded or WebGL stalls during the intro.
  useEffect(() => {
    if (introRevealed) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setIntroRevealed(true)
      return
    }
    const timer = window.setTimeout(() => setIntroRevealed(true), 5600)
    return () => window.clearTimeout(timer)
  }, [introRevealed])

  useEffect(() => {
    if (isEditing) {
      setIntroRevealed(true)
      setView('nickname')
    }
  }, [isEditing])

  useEffect(() => {
    if (!hasInteractedRef.current) return
    const timer = window.setTimeout(() => {
      if (isNicknameOpen) {
        inputRef.current?.focus({ preventScroll: true })
      } else {
        startButtonRef.current?.focus({ preventScroll: true })
      }
    }, 180)
    return () => window.clearTimeout(timer)
  }, [isNicknameOpen])

  function handleGetStarted() {
    hasInteractedRef.current = true
    setIntroRevealed(true)
    setError('')
    setView('nickname')
  }

  function handleCancel() {
    if (isEditing && onCancel) {
      onCancel()
      return
    }
    hasInteractedRef.current = true
    setError('')
    setView('hero')
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedNickname = nickname.trim()
    if (!trimmedNickname) {
      setError('Enter a nickname to continue.')
      inputRef.current?.focus()
      return
    }
    onContinue(trimmedNickname)
  }

  const shellClasses = [
    'welcome-shell',
    introRevealed ? 'is-revealed' : 'is-intro',
    isNicknameOpen ? 'is-nickname-open' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <main className={shellClasses}>
      {/* Mounted once outside hero/nickname transitions so the tunnel animation never restarts. */}
      <MovieBackdrop dimmed={isNicknameOpen} onIntroComplete={handleIntroComplete} />

      <header className="site-header">
        <Brand />
      </header>

      <section className="welcome-stage" aria-live="polite">
        <div
          className={`welcome-panel welcome-hero${isNicknameOpen ? ' is-hidden' : ' is-active'}`}
          aria-hidden={isNicknameOpen || !introRevealed}
          inert={isNicknameOpen || !introRevealed}
        >
          <div className="welcome-eyebrow reveal-step reveal-1">
            <span className="welcome-eyebrow-line" aria-hidden="true" />
            <span>YOUR FRONT ROW, TOGETHER</span>
            <span className="welcome-eyebrow-line" aria-hidden="true" />
          </div>

          <h1 id="welcome-title" className="welcome-headline">
            <span className="headline-line reveal-step reveal-2">Good stories are better</span>
            <em className="headline-accent reveal-step reveal-3">shared.</em>
          </h1>

          <p className="welcome-description reveal-step reveal-4">
            Settle in with your people, wherever they are. Synchronized cinema nights in one quiet, private room.
          </p>

          <div className="welcome-cta-wrap reveal-step reveal-5">
            <button
              ref={startButtonRef}
              className="welcome-cta"
              type="button"
              onClick={handleGetStarted}
            >
              <span>Get Started</span>
              <ArrowRight size={17} aria-hidden="true" />
            </button>
          </div>

          <div className="welcome-note reveal-step reveal-6">
            <Clapperboard size={15} aria-hidden="true" />
            <span>A little closer, even from far away.</span>
          </div>
        </div>

        <div
          className={`welcome-panel welcome-nickname-wrap${isNicknameOpen ? ' is-active' : ' is-hidden'}`}
          aria-hidden={!isNicknameOpen}
          inert={!isNicknameOpen}
        >
          <div className="nickname-panel" role="region" aria-labelledby="nickname-title">
            <div className="panel-kicker">LET’S GET ACQUAINTED</div>
            <h2 id="nickname-title">{isEditing ? 'Change your name' : 'What should we call you?'}</h2>
            <p className="panel-description">Choose a nickname your friends will recognize.</p>
            <form onSubmit={handleSubmit} noValidate>
              <label htmlFor="nickname">Your nickname</label>
              <input
                ref={inputRef}
                id="nickname"
                name="nickname"
                type="text"
                autoComplete="nickname"
                autoFocus={isEditing}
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
              {error ? (
                <p className="form-error" id="nickname-error" role="alert">{error}</p>
              ) : (
                <p className="input-hint" id="nickname-hint">Just a name. No account needed.</p>
              )}
              <button className="primary-button" type="submit">
                {isEditing ? 'Save nickname' : 'Continue'}
                <ArrowRight size={17} aria-hidden="true" />
              </button>
              <button className="cancel-button" type="button" onClick={handleCancel}>
                Cancel
              </button>
            </form>
            <div className="privacy-note">
              <ShieldCheck size={14} aria-hidden="true" />
              <span>Your name stays on this device.</span>
            </div>
          </div>
        </div>
      </section>

      <footer className="welcome-footer">
        <span>MADE FOR THE MOVIE NIGHTS YOU MISS</span>
<span>© {new Date().getFullYear()} TELECAST</span>
      </footer>
    </main>
  )
}
