import { useState } from 'react'
import { DoorOpen, Film } from 'lucide-react'
import { Brand } from '../components/Brand'
import { CreateRoomDialog } from '../components/CreateRoomDialog'
import type { RoomCapacity } from '../types/rooms'

type RoomUnavailablePageProps = { message: string; busy: boolean; error: string; onCreateRoom: (capacity: RoomCapacity) => Promise<boolean>; onClearError: () => void }

export function RoomUnavailablePage({ message, busy, error, onCreateRoom, onClearError }: RoomUnavailablePageProps) {
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  return <main className="home-shell status-page">
    <header className="home-header"><Brand /></header>
    <section className="status-card" aria-labelledby="unavailable-title">
      <span className="status-icon"><DoorOpen size={23} /></span>
      <span className="panel-kicker">ROOM STATUS</span>
      <h1 id="unavailable-title">Room not available</h1>
      <p>{message}</p>
      <button className="primary-button" type="button" onClick={() => { onClearError(); setCreateDialogOpen(true) }}><Film size={16} /> Create a new room</button>
      <a className="status-home-link" href="/">Back to home</a>
    </section>
    <CreateRoomDialog open={createDialogOpen} busy={busy} error={error} onClose={() => setCreateDialogOpen(false)} onCreate={onCreateRoom} />
<footer className="home-footer"><Brand compact /><span>Turning Distance into Togetherness.</span><span>© {new Date().getFullYear()} TELECAST</span></footer>
  </main>
}
