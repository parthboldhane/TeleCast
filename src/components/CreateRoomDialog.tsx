import { useEffect, useState, type FormEvent } from 'react'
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

  useEffect(() => {
    if (!open) {
      setCapacity(null)
      return
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose, open])

  if (!open) return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (capacity === null || busy) return
    if (await onCreate(capacity)) onClose()
  }

  return (
    <div className="dialog-backdrop">
      <section className="room-dialog create-room-dialog" role="dialog" aria-modal="true" aria-labelledby="create-room-title" aria-describedby="create-room-description">
        <button className="dialog-close" type="button" onClick={onClose} disabled={busy} aria-label="Close dialog"><X size={18} /></button>
        <span className="panel-kicker">MAKE ROOM FOR YOUR PEOPLE</span>
        <h2 id="create-room-title">Choose a room size</h2>
        <p className="panel-description" id="create-room-description">Choose how many people can join this room.</p>
        <form onSubmit={handleSubmit}>
          <fieldset className="room-size-options" aria-label="Room size">
            {roomSizes.map((size, index) => (
              <label className={`feature-card room-size-choice${capacity === size.capacity ? ' is-selected' : ''}`} key={size.capacity}>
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
              </label>
            ))}
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="create-room-actions">
            <button className="cancel-button" type="button" onClick={onClose} disabled={busy}>Cancel</button>
            <button className="primary-button" type="submit" disabled={capacity === null || busy}>{busy ? 'Creating…' : 'Create room'}<ArrowRight size={17} /></button>
          </div>
        </form>
      </section>
    </div>
  )
}
