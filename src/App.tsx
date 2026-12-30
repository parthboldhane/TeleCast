import { useEffect, useRef, useState } from 'react'
import { useNickname } from './hooks/useNickname'
import { useParticipantId } from './hooks/useParticipantId'
import { useRoomSession } from './hooks/useRoomSession'
import { HomePage } from './pages/HomePage'
import { RoomPage } from './pages/RoomPage'
import { WelcomePage } from './pages/WelcomePage'

export default function App() {
  const { nickname, saveNickname } = useNickname()
  const participantId = useParticipantId()
  const [editing, setEditing] = useState(false)
  const inviteCode = useState(() => new URLSearchParams(window.location.search).get('room') ?? '')[0]
  const handledInvite = useRef(false)
  const roomSession = useRoomSession(nickname, participantId)

  useEffect(() => {
    if (!nickname || !inviteCode || handledInvite.current) return
    handledInvite.current = true
    void roomSession.joinRoom(inviteCode)
  }, [inviteCode, nickname, roomSession.joinRoom])

  useEffect(() => {
    if (!roomSession.room) return
    const url = new URL(window.location.href)
    url.searchParams.set('room', roomSession.room.code)
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }, [roomSession.room?.code])

  if (!nickname || editing) {
    return (
      <WelcomePage
        initialNickname={editing ? nickname ?? '' : ''}
        isEditing={editing}
        onCancel={editing ? () => setEditing(false) : undefined}
        onContinue={(nextNickname) => {
          if (saveNickname(nextNickname)) setEditing(false)
        }}
      />
    )
  }

  if (roomSession.room) {
    return (
      <RoomPage
        room={roomSession.room}
        participantId={participantId}
        notices={roomSession.notices}
        error={roomSession.error}
        busy={roomSession.busy}
        connectionState={roomSession.connectionState}
        playback={roomSession.room.playback}
        activePanel={roomSession.room.activePanel}
        onOpenYouTube={roomSession.openYouTube}
        onLoadVideo={roomSession.loadVideo}
        onPlaybackCommand={roomSession.sendPlaybackCommand}
        onLeave={() => void roomSession.leaveRoom()}
        onClose={() => void roomSession.closeRoom()}
      />
    )
  }

  return (
    <HomePage
      nickname={nickname}
      busy={roomSession.busy}
      error={roomSession.error}
      onEditNickname={() => setEditing(true)}
      onCreateRoom={() => void roomSession.createRoom()}
      onJoinRoom={roomSession.joinRoom}
      onClearError={roomSession.clearError}
    />
  )
}
