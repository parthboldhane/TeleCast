import { useEffect, useRef, useState } from 'react'
import { useNickname } from './hooks/useNickname'
import { useParticipantId } from './hooks/useParticipantId'
import { useRoomSession } from './hooks/useRoomSession'
import { HomePage } from './pages/HomePage'
import { RoomPage } from './pages/RoomPage'
import { WelcomePage } from './pages/WelcomePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { RoomUnavailablePage } from './pages/RoomUnavailablePage'
import { RoomLoadingPage } from './pages/RoomLoadingPage'
import { readRoomCodeFromUrl } from './utils/roomLinks'

export default function App() {
  const { nickname, saveNickname, clearNickname } = useNickname()
  const participantId = useParticipantId()
  const [editing, setEditing] = useState(false)
  const route = useState(() => {
    const url = new URL(window.location.href)
    const roomPath = url.pathname.match(/^\/room\/([^/]+)\/?$/i)?.[1]
    const validCode = readRoomCodeFromUrl(url)
    const hasQueryInvite = url.searchParams.has('room')
    return {
      known: url.pathname === '/' || roomPath !== undefined,
      hasInvite: roomPath !== undefined || hasQueryInvite,
      inviteCode: validCode || roomPath || url.searchParams.get('room') || '',
    }
  })[0]
  const inviteCode = route.inviteCode
  const [inviteAttempt, setInviteAttempt] = useState(0)
  const [invitePending, setInvitePending] = useState(() => Boolean(route.hasInvite && nickname))
  const handledInvite = useRef(false)
  const roomSession = useRoomSession(nickname, participantId)

  useEffect(() => {
    if (!nickname || !route.hasInvite || handledInvite.current) return
    handledInvite.current = true
    setInvitePending(true)
    void roomSession.joinRoom(inviteCode).then((joined) => {
      if (!joined) handledInvite.current = false
      setInvitePending(false)
    })
  }, [inviteAttempt, inviteCode, nickname, route.hasInvite, roomSession.joinRoom])

  useEffect(() => {
    if (!roomSession.room) return
    const url = new URL(window.location.href)
    url.pathname = `/room/${roomSession.room.code}`
    url.searchParams.delete('room')
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }, [roomSession.room?.code])

  if (!route.known) return <NotFoundPage />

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
        onRetryConnection={roomSession.retryConnection}
        playback={roomSession.room.playback}
        messages={roomSession.room.messages}
        reactions={roomSession.reactions}
        activePanel={roomSession.room.activePanel}
        onOpenYouTube={roomSession.openYouTube}
        onLoadVideo={roomSession.loadVideo}
        onPlaybackCommand={roomSession.sendPlaybackCommand}
        onPlaybackEnded={roomSession.sendPlaybackEnded}
        onBufferingChange={roomSession.sendPlaybackBuffering}
        onSendChatMessage={roomSession.sendChatMessage}
        onTypingChange={roomSession.sendChatTyping}
        typingNickname={roomSession.typingNickname}
        myPingMs={roomSession.myPingMs}
        onAddQueue={roomSession.addQueueItem}
        onRemoveQueue={roomSession.removeQueueItem}
        onRemoveParticipant={roomSession.removeParticipant}
        onSendReaction={roomSession.sendReaction}
        screenSignals={roomSession.screenSignals}
        callSignals={roomSession.callSignals}
        onGetCallIceServers={roomSession.getCallIceServers}
        onSendCallSignal={roomSession.sendCallSignal}
        onUpdateCallMediaState={roomSession.updateCallMediaState}
        onStartScreenShare={roomSession.startScreenShare}
        onStopScreenShare={roomSession.stopScreenShare}
        getScreenShareIceServers={roomSession.getScreenShareIceServers}
        sendScreenShareSignal={roomSession.sendScreenShareSignal}
        onLeave={() => void roomSession.leaveRoom()}
        onClose={() => void roomSession.closeRoom()}
      />
    )
  }

  if (roomSession.unavailable) {
    return <RoomUnavailablePage message={roomSession.unavailable.message} busy={roomSession.busy} error={roomSession.error} onCreateRoom={roomSession.createRoom} onClearError={roomSession.clearError} />
  }

  if (invitePending) {
    return <RoomLoadingPage label="Joining room" error={roomSession.error} onRetry={roomSession.retryConnection} />
  }

  return (
    <HomePage
      nickname={nickname}
      busy={roomSession.busy}
      error={roomSession.error}
      inviteCode={route.hasInvite ? inviteCode || ' ' : ''}
      onEditNickname={() => setEditing(true)}
      onLogout={() => {
        clearNickname()
        window.location.assign('/')
      }}
      onCreateRoom={roomSession.createRoom}
      onJoinRoom={roomSession.joinRoom}
      onRetryInvite={() => {
        if (!route.hasInvite) return
        handledInvite.current = false
        setInvitePending(true)
        setInviteAttempt((attempt) => attempt + 1)
      }}
      onClearError={roomSession.clearError}
    />
  )
}
