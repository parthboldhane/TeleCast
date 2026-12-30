import { useEffect, useRef, useState } from 'react'
import { useNickname } from './hooks/useNickname'
import { useParticipantId } from './hooks/useParticipantId'
import { useRoomSession } from './hooks/useRoomSession'
import { HomePage } from './pages/HomePage'
import { RoomPage } from './pages/RoomPage'
import { WelcomePage } from './pages/WelcomePage'
import { readRoomCodeFromUrl } from './utils/roomLinks'

export default function App() {
  const { nickname, saveNickname } = useNickname()
  const participantId = useParticipantId()
  const [editing, setEditing] = useState(false)
  const inviteCode = useState(() => readRoomCodeFromUrl(new URL(window.location.href)))[0]
  const [inviteAttempt, setInviteAttempt] = useState(0)
  const handledInvite = useRef(false)
  const roomSession = useRoomSession(nickname, participantId)

  useEffect(() => {
    if (!nickname || !inviteCode || handledInvite.current) return
    handledInvite.current = true
    void roomSession.joinRoom(inviteCode).then((joined) => {
      if (!joined) handledInvite.current = false
    })
  }, [inviteAttempt, inviteCode, nickname, roomSession.joinRoom])

  useEffect(() => {
    if (!roomSession.room) return
    const url = new URL(window.location.href)
    url.pathname = `/room/${roomSession.room.code}`
    url.searchParams.delete('room')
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

  return (
    <HomePage
      nickname={nickname}
      busy={roomSession.busy}
      error={roomSession.error}
      inviteCode={inviteCode}
      onEditNickname={() => setEditing(true)}
      onCreateRoom={() => void roomSession.createRoom()}
      onJoinRoom={roomSession.joinRoom}
      onRetryInvite={() => {
        if (!inviteCode) return
        handledInvite.current = false
        setInviteAttempt((attempt) => attempt + 1)
      }}
      onClearError={roomSession.clearError}
    />
  )
}
