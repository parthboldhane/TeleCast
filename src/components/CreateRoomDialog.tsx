import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react'
import { ArrowRight, X } from 'lucide-react'
import fiveSeatSofa from '../assets/room-five-seat.svg'
import twoSeatCouch from '../assets/room-two-seat.svg'
import type { RoomCapacity } from '../types/rooms'

type CreateRoomDialogProps = {
  open: boolean
  busy: boolean
  error: string
  onClose: () => void
  onCreate: (capacity: RoomCapacity) => Promise<boolean>
}

const roomSizes: Array<{ capacity: RoomCapacity; label: string; description: string; image: string }> = [
  { capacity: 2, label: '2 people', description: 'A cosy seat for two.', image: twoSeatCouch },
  { capacity: 5, label: '5 people', description: 'Room for the whole group.', image: fiveSeatSofa },
]

export function CreateRoomDialog({ open, busy, error, onClose, onCreate }: CreateRoomDialogProps) {
  const [capacity, setCapacity] = useState<RoomCapacity | null>(null)
  const [isClosing, setIsClosing] = useState(false)
  const dialogRef = useRef<HTMLElement>(null)

  const closeDialog = useCallback(() => {
    if (busy || isClosing) return
    setIsClosing(true)
    window.setTimeout(onClose, 180)
  }, [busy, isClosing, onClose])

  useEffect(() => {
    if (!open) {
      setCapacity(null)
      setIsClosing(false)
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault()
        closeDialog()
        return
      }
      if (event.key !== 'Tab') return
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [href], [tabindex]:not([tabindex="-1"])')
      if (!focusable?.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, closeDialog, open])

  if (!open) return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (capacity === null || busy) return
    if (await onCreate(capacity)) closeDialog()
  }

  return (
    <div className={`dialog-backdrop create-room-backdrop${isClosing ? ' is-closing' : ''}`} onMouseDown={(event) => { if (event.target === event.currentTarget) closeDialog() }}>
      <section ref={dialogRef} className="room-dialog create-room-dialog" data-state={isClosing ? 'closing' : 'open'} role="dialog" aria-modal="true" aria-labelledby="create-room-title" aria-describedby="create-room-description">
        <button className="dialog-close" type="button" onClick={closeDialog} disabled={busy || isClosing} aria-label="Close dialog"><X size={18} /></button>
        <span className="panel-kicker">MAKE ROOM FOR YOUR PEOPLE</span>
        <h2 id="create-room-title">Choose a room size</h2>
        <p className="panel-description" id="create-room-description">Choose how many people can join this room.</p>
        <form onSubmit={handleSubmit}>
          <fieldset className="room-size-options" aria-label="Room size">
            {roomSizes.map((size, index) => (
              <label className={`feature-card room-size-choice${capacity === size.capacity ? ' is-selected' : ''}`} key={size.capacity} style={{ '--card-order': index } as CSSProperties}>
                <input
                  type="radio"
                  name="room-capacity"
                  value={size.capacity}
                  checked={capacity === size.capacity}
                  onChange={() => setCapacity(size.capacity)}
                  autoFocus={index === 0}
                  disabled={busy}
                />
                <img className="room-size-illustration" src={size.image} alt="" aria-hidden="true" />
                <span className="feature-card-title">{size.label}</span>
                <span className="feature-card-description">{size.description}</span>
                <span className="room-size-selection-mark" aria-hidden="true">✓</span>
                <span className="room-size-seat-dots" aria-hidden="true">{Array.from({ length: size.capacity }, (_, dotIndex) => <i key={dotIndex} style={{ '--seat-order': dotIndex } as CSSProperties} />)}</span>
              </label>
            ))}
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="create-room-actions">
            <button className="cancel-button" type="button" onClick={closeDialog} disabled={busy || isClosing}>Cancel</button>
            <button className="primary-button" type="submit" disabled={capacity === null || busy}>{busy ? 'Creating…' : 'Create room'}<ArrowRight size={17} /></button>
          </div>
        </form>
      </section>
    </div>
  )
}
