import { useState } from 'react'
import { Check, Copy, DoorOpen, Link2, Play, Share2, UsersRound } from 'lucide-react'
import { Brand } from '../components/Brand'
import { YouTubePlayer } from '../components/YouTubePlayer'
import { ScreenSharePanel } from '../components/ScreenSharePanel'
import { ChatPanel } from '../components/ChatPanel'
import { ReactionLayer, ReactionPicker } from '../components/ReactionLayer'
import { VoiceVideoCall } from '../components/VoiceVideoCall'
import type { CallSignalMessage, ChatMessage, ParticipantMediaState, PlaybackState, ReactionEmoji, ReactionEvent, ScreenShareSignalMessage, ScreenShareState } from '../types/rooms'
import type { RoomNotice, RoomSnapshot } from '../types/rooms'
import { createRoomInvitationUrl } from '../utils/roomLinks'

type RoomPageProps = {
  room: RoomSnapshot
  participantId: string
  notices: RoomNotice[]
  error: string
  busy: boolean
  connectionState: 'offline' | 'connected' | 'reconnecting'
  playback: PlaybackState
  messages: ChatMessage[]
  reactions: ReactionEvent[]
  activePanel: 'room' | 'youtube'
  onOpenYouTube: () => Promise<{ ok: true } | { ok: false; message: string }>
  onLoadVideo: (url: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onPlaybackCommand: (action: 'play' | 'pause' | 'seek', position?: number) => Promise<{ ok: true } | { ok: false; message: string }>
  onSendChatMessage: (text: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onSendReaction: (emoji: ReactionEmoji) => Promise<{ ok: true } | { ok: false; message: string }>
  screenSignals: ScreenShareSignalMessage[]
  callSignals: CallSignalMessage[]
  onGetCallIceServers: () => Promise<{ urls: string[]; username?: string; credential?: string }[]>
  onSendCallSignal: (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit) => Promise<boolean>
  onUpdateCallMediaState: (mediaState: ParticipantMediaState) => Promise<boolean>
  onStartScreenShare: () => Promise<{ ok: true; sharing: ScreenShareState } | { ok: false; message: string }>
  onStopScreenShare: () => Promise<{ ok: true } | { ok: false; message: string }>
  getScreenShareIceServers: () => Promise<{ urls: string[]; username?: string; credential?: string }[]>
  sendScreenShareSignal: (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit) => Promise<boolean>
  onLeave: () => void
  onClose: () => void
}

function getInvitationLink(code: string) {
  return createRoomInvitationUrl(window.location.origin, code)
}

export function RoomPage({ room, participantId, notices, error, busy, connectionState, playback, messages, reactions, activePanel, onOpenYouTube, onLoadVideo, onPlaybackCommand, onSendChatMessage, onSendReaction, screenSignals, callSignals, onGetCallIceServers, onSendCallSignal, onUpdateCallMediaState, onStartScreenShare, onStopScreenShare, getScreenShareIceServers, sendScreenShareSignal, onLeave, onClose }: RoomPageProps) {
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [openError, setOpenError] = useState('')
  const [reactionError, setReactionError] = useState('')
  const isHost = room.participants.some((participant) => participant.id === participantId && participant.isHost)
  const inviteLink = getInvitationLink(room.code)

  async function copyValue(kind: 'code' | 'link', value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(kind)
      window.setTimeout(() => setCopied(null), 1800)
    } catch {
      setCopied(null)
    }
  }

  async function shareInvite() {
    if (!navigator.share) return
    try {
      await navigator.share({ title: 'Join my TeleCast room', text: `Room code: ${room.code}`, url: inviteLink })
    } catch (shareError) {
      if (shareError instanceof Error && shareError.name !== 'AbortError') setCopied(null)
    }
  }

  return (
    <main className="home-shell room-shell">
      <header className="home-header">
        <Brand />
        <div className={`connection-pill ${connectionState}`} aria-live="polite">
          <span className="connection-dot" />
          {connectionState === 'connected' ? 'Connected' : connectionState === 'reconnecting' ? 'Reconnecting…' : 'Offline'}
        </div>
      </header>
      <section className="room-content" aria-labelledby="room-title">
        <div className="room-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> YOUR ROOM IS READY</div>
            <h1 id="room-title">You’re in the <span>same room.</span></h1>
            <p>Send the invite to your friend and save them a seat.</p>
          </div>
          <span className="room-capacity"><UsersRound size={15} /> {room.participants.length} / {room.capacity} here</span>
        </div>

        {error && <p className="room-error" role="alert">{error}</p>}

        <section className="watch-launch-card" aria-labelledby="watch-launch-title">
          <span className="panel-kicker">{activePanel === 'youtube' ? 'THE ROOM IS READY' : 'READY WHEN YOU ARE'}</span>
          <h2 id="watch-launch-title">{activePanel === 'youtube' ? 'YouTube is open for the room.' : 'Make it a movie night.'}</h2>
          {activePanel === 'room' && <p>Open the shared YouTube player or share a screen with everyone in this room.</p>}
          {openError && <p className="room-error" role="alert">{openError}</p>}
          <div className="watch-actions">
            {activePanel === 'room' && <button className="primary-button" type="button" onClick={() => {
              setOpenError('')
              void onOpenYouTube().then((result) => { if (!result.ok) setOpenError(result.message) })
            }}><Play size={16} fill="currentColor" /> Watch YouTube</button>}
            <ScreenSharePanel room={room} participantId={participantId} signals={screenSignals} reactions={reactions} onStart={onStartScreenShare} onStop={onStopScreenShare} getIceServers={getScreenShareIceServers} sendSignal={sendScreenShareSignal} />
          </div>
        </section>
        <div className={`room-media-layout${activePanel === 'youtube' ? ' has-youtube' : ''}`}>
          {activePanel === 'youtube' && <div className="room-media-player">
            <YouTubePlayer playback={playback} onLoadVideo={onLoadVideo} onCommand={onPlaybackCommand} />
            {!room.screenShare && <div className="youtube-reaction-stage"><ReactionLayer reactions={reactions} /></div>}
          </div>}
          <VoiceVideoCall room={room} participantId={participantId} signals={callSignals} getIceServers={onGetCallIceServers} sendSignal={onSendCallSignal} updateMediaState={onUpdateCallMediaState} />
        </div>
        <ReactionPicker onReact={(emoji) => {
          setReactionError('')
          void onSendReaction(emoji).then((result) => { if (!result.ok) setReactionError(result.message) })
        }} error={reactionError} />

        <ChatPanel messages={messages} participantId={participantId} onSend={onSendChatMessage} />

        <div className="room-grid">
          <section className="room-panel invite-panel" aria-labelledby="invite-title">
            <span className="panel-kicker">PASS THE POPCORN</span>
            <h2 id="invite-title">Invite a friend</h2>
            <p className="panel-description">They can join with this room code or your private link.</p>
            <div className="invite-code-row">
              <div>
                <span className="invite-label">ROOM CODE</span>
                <strong className="room-code-value">{room.code}</strong>
              </div>
              <button className="icon-action" type="button" onClick={() => void copyValue('code', room.code)} aria-label="Copy room code">
                {copied === 'code' ? <Check size={17} /> : <Copy size={17} />}
              </button>
            </div>
            <div className="invite-link-row">
              <Link2 size={16} aria-hidden="true" />
              <span>{inviteLink}</span>
              <button className="icon-action" type="button" onClick={() => void copyValue('link', inviteLink)} aria-label="Copy invitation link">
                {copied === 'link' ? <Check size={17} /> : <Copy size={17} />}
              </button>
            </div>
            <div className="invite-actions">
              <button className="secondary-button" type="button" onClick={() => void copyValue('link', inviteLink)}>
                {copied === 'link' ? <Check size={16} /> : <Link2 size={16} />}{copied === 'link' ? 'Link copied' : 'Copy invite link'}
              </button>
              {typeof navigator.share === 'function' && <button className="secondary-button" type="button" onClick={() => void shareInvite()}><Share2 size={16} /> Share invite</button>}
            </div>
            {copied === 'code' && <span className="copy-feedback" role="status">Room code copied</span>}
          </section>

          <section className="room-panel participants-panel" aria-labelledby="participants-title">
            <div className="room-panel-heading">
              <div><span className="panel-kicker">THE COUCH</span><h2 id="participants-title">Participants</h2></div>
              <span className="participants-count">{room.participants.length} of {room.capacity}</span>
            </div>
            <ul className="participant-list" aria-live="polite">
              {room.participants.map((participant) => (
                <li className="participant-row" key={participant.id}>
                  <span className="avatar" aria-hidden="true">{participant.nickname.charAt(0).toUpperCase()}</span>
                  <span className="participant-copy"><strong>{participant.nickname}{participant.id === participantId ? ' (you)' : ''}</strong><span>{participant.connected ? 'In the room' : 'Reconnecting…'}</span></span>
                  {participant.isHost && <span className="host-badge">HOST</span>}
                  <span className={`presence-dot ${participant.connected ? 'online' : 'waiting'}`} aria-label={participant.connected ? 'Connected' : 'Reconnecting'} />
                </li>
              ))}
            </ul>
            <div className="room-notices" aria-live="polite">
              <span className="invite-label">ROOM ACTIVITY</span>
              {notices.length === 0 ? <p>Room activity will appear here.</p> : notices.slice(-4).map((notice) => (
                <p key={notice.id}>{notice.nickname} {notice.kind === 'joined' ? 'joined the room' : notice.kind === 'left' ? 'left the room' : 'reconnected'} <time dateTime={new Date(notice.createdAt).toISOString()}>{new Date(notice.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></p>
              ))}
            </div>
          </section>
        </div>

        <div className="room-footer-actions">
          {isHost && <button className="close-room-button" type="button" disabled={busy} onClick={onClose}>Close room</button>}
          <button className="leave-room-button" type="button" disabled={busy} onClick={onLeave}><DoorOpen size={16} /> Leave room</button>
        </div>
      </section>
      <footer className="home-footer"><Brand compact /><span>Turning Distance into Togetherness.</span><span>© 2026 TELECAST</span></footer>
    </main>
  )
}
