import { memo } from 'react'

function CreditBlock() {
  return (
    <div className="theatre-credits-set">
      <div className="theatre-c-kicker">TeleCast Presents</div>
      <div className="theatre-c-title">A Night Worth Sharing</div>
      <div className="theatre-c-sub">Starring: You and Your People</div>
      <div className="theatre-c-rule" />
      <div className="theatre-c-grid">
        <div className="theatre-c-role">Directed By</div>
        <div className="theatre-c-name">Your Group Chat</div>
        <div className="theatre-c-role">Shared Screen</div>
        <div className="theatre-c-name">In Perfect Sync</div>
        <div className="theatre-c-role">Soundtrack</div>
        <div className="theatre-c-name">Laughter &amp; Reactions</div>
        <div className="theatre-c-role">Location</div>
        <div className="theatre-c-name">Wherever You Are</div>
        <div className="theatre-c-role">Created With</div>
        <div className="theatre-c-name">TeleCast</div>
        <div className="theatre-c-role">Intermission</div>
        <div className="theatre-c-name">Whenever You Say</div>
      </div>
      <div className="theatre-c-small">
        Private Watch Parties · Screen Sharing
        <br />
        Live Chat · Voice &amp; Video · Reactions
      </div>
      <div className="theatre-c-rule" />
      <div className="theatre-c-sub">A little closer, even from far away</div>
      <div className="theatre-c-small">Turning Distance into Togetherness</div>
    </div>
  )
}

export const TheatreBackdrop = memo(function TheatreBackdrop() {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
  const imageSrc = `${base}/theatre/auditorium-bg.jpg`

  return (
    <div className="theatre-backdrop" aria-hidden="true">
      <div className="theatre-auditorium-plate">
        <img className="theatre-auditorium-photo" src={imageSrc} alt="" />
        <div className="theatre-projection-spill" />
        <div className="theatre-projection-screen">
          <div className="theatre-credits-plane">
            <div className="theatre-credits-track">
              <CreditBlock />
              {/* Exact duplicate enables a mathematically seamless continuous upward loop. */}
              <CreditBlock />
            </div>
          </div>
        </div>
      </div>
      <div className="theatre-ambient-scrim" />
    </div>
  )
})
