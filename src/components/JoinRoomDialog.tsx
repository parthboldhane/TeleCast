import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, X } from 'lucide-react'
import { Skeleton } from './Skeleton'

type JoinRoomDialogProps = {
  open: boolean
  busy: boolean
  error: string
  onClose: () => void
  onJoin: (roomCode: string) => Promise<boolean>
}

export function JoinRoomDialog({ open, busy, error, onClose, onJoin }: JoinRoomDialogProps) {
  const [roomCode, setRoomCode] = useState('')

  useEffect(() => {
    if (!open) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose, open])

  if (!open) return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const joined = await onJoin(roomCode)
    if (joined) {
      setRoomCode('')
      onClose()
    }
  }

  return (
    <div className="dialog-backdrop">
      <section className="room-dialog" role="dialog" aria-modal="true" aria-labelledby="join-room-title">
        <button className="dialog-close" type="button" onClick={onClose} disabled={busy} aria-label="Close dialog"><X size={18} /></button>
        <span className="panel-kicker">YOUR FRIEND SAVED YOU A SEAT</span>
        <h2 id="join-room-title">Join a room</h2>
        <p className="panel-description">Enter the 8-character room code from your invite.</p>
        <form onSubmit={handleSubmit}>
          <label htmlFor="room-code">Room code</label>
          <input
            id="room-code"
            name="room-code"
            type="text"
            autoFocus
            autoComplete="off"
            maxLength={8}
            placeholder="e.g. 7K2M9R4B"
            value={roomCode}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'join-room-error' : 'room-code-hint'}
            onChange={(event) => setRoomCode(event.target.value.toUpperCase())}
            required
          />
          {error ? <p className="form-error" id="join-room-error" role="alert">{error}</p> : <p className="input-hint" id="room-code-hint">Room codes use letters and numbers, excluding lookalikes.</p>}
          {busy && <div className="join-loading-skeleton" aria-label="Joining room"><Skeleton /><Skeleton /><Skeleton /></div>}
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Joining…' : 'Join room'}<ArrowRight size={17} /></button>
        </form>
      </section>
    </div>
  )
}
