import { useCallback, useEffect, useRef, useState } from 'react'
import { Bell, BellOff, Check, Copy, DoorOpen, Expand, Link2, Play, Share2, UsersRound, X, PictureInPicture2 } from 'lucide-react'
import { createPortal } from 'react-dom'
import { Brand } from '../components/Brand'
import { YouTubePlayer } from '../components/YouTubePlayer'
import { ScreenSharePanel } from '../components/ScreenSharePanel'
import { ReactionPicker, REACTION_OPTIONS } from '../components/ReactionLayer'
import { RoomSidePanel } from '../components/RoomSidePanel'
import { MessagePopups } from '../components/MessagePopups'
import { Skeleton } from '../components/Skeleton'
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
  onRetryConnection: () => void
  playback: PlaybackState
  messages: ChatMessage[]
  reactions: ReactionEvent[]
  activePanel: 'room' | 'youtube'
  onOpenYouTube: () => Promise<{ ok: true } | { ok: false; message: string }>
  onLoadVideo: (url: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onPlaybackCommand: (action: 'play' | 'pause' | 'seek', position?: number) => Promise<{ ok: true } | { ok: false; message: string }>
  onPlaybackEnded: (videoId: string, version: number) => void
  onBufferingChange: (buffering: boolean) => void
  onSendChatMessage: (text: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onTypingChange: (isTyping: boolean) => void
  typingNickname: string | null
  myPingMs: number | null
  onAddQueue: (url: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onRemoveQueue: (itemId: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onRemoveParticipant: (targetId: string) => Promise<{ ok: true } | { ok: false; message: string }>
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

const POPUP_PREFERENCE_KEY = 'telecast.messagePopups.enabled'
const NOTIFICATION_PREFERENCE_KEY = 'telecast.notifications.enabled'
const HIDE_NOTIFICATION_TEXT_KEY = 'telecast.notifications.hideText'
type DocumentPipWindow = Window & { documentPictureInPicture?: { requestWindow: (options?: { width?: number; height?: number }) => Promise<Window> } }

function showNotification(title: string, options: NotificationOptions): Notification | null {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return null
    return new Notification(title, options)
  } catch {
    return null
  }
}

function readPopupPreference() {
  try { return window.localStorage.getItem(POPUP_PREFERENCE_KEY) !== 'false' }
  catch { return true }
}

export function RoomPage({ room, participantId, notices, error, busy, connectionState, onRetryConnection, playback, messages, reactions, activePanel, onOpenYouTube, onLoadVideo, onPlaybackCommand, onPlaybackEnded, onBufferingChange, onSendChatMessage, onTypingChange, typingNickname, myPingMs, onAddQueue, onRemoveQueue, onRemoveParticipant, onSendReaction, screenSignals, callSignals, onGetCallIceServers, onSendCallSignal, onUpdateCallMediaState, onStartScreenShare, onStopScreenShare, getScreenShareIceServers, sendScreenShareSignal, onLeave, onClose }: RoomPageProps) {
  const roomElement = useRef<HTMLElement>(null)
  const [copied, setCopied] = useState<'code' | 'link' | null>(null)
  const [collapsed, setCollapsed] = useState(false)
  const [participantsOpen, setParticipantsOpen] = useState(false)
  const [theatre, setTheatre] = useState(false)
  const [openError, setOpenError] = useState('')
  const [reactionError, setReactionError] = useState('')
  const [messagePopupsEnabled, setMessagePopupsEnabled] = useState(readPopupPreference)
  const [pipWindow, setPipWindow] = useState<Window | null>(null)
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => { try { return localStorage.getItem(NOTIFICATION_PREFERENCE_KEY) === 'true' && Notification.permission === 'granted' } catch { return false } })
  const [hideNotificationText, setHideNotificationText] = useState(() => { try { return localStorage.getItem(HIDE_NOTIFICATION_TEXT_KEY) !== 'false' } catch { return true } })
  const [miniExpanded, setMiniExpanded] = useState(false)
  const [miniTilesTarget, setMiniTilesTarget] = useState<HTMLElement | null>(null)
  const [miniDraft, setMiniDraft] = useState('')
  const [messagePopups, setMessagePopups] = useState<ChatMessage[]>([])
  const seenMessageIdsRef = useRef(new Set(messages.map((message) => message.id)))
  const seenReactionIdsRef = useRef(new Set(reactions.map((reaction) => reaction.id)))
  const pendingReactionsRef = useRef<ReactionEvent[]>([])
  const reactionNotificationTimerRef = useRef<number | null>(null)
  const popupListRef = useRef<ChatMessage[]>([])
  const popupTimersRef = useRef(new Map<string, number>())
  const [shareTarget, setShareTarget] = useState<HTMLElement | null>(null)
  const [callTarget, setCallTarget] = useState<HTMLElement | null>(null)
  const setShareTargetRef = useCallback((node: HTMLSpanElement | null) => setShareTarget(node), [])
  const setCallTargetRef = useCallback((node: HTMLSpanElement | null) => setCallTarget(node), [])
  const isHost = room.participants.some((participant) => participant.id === participantId && participant.isHost)
  const otherParticipants = room.participants.filter((participant) => participant.id !== participantId)
  const friend = otherParticipants[0]
  const connectedOthers = otherParticipants.filter((participant) => participant.connected).length
  const hasManyParticipants = room.participants.length >= 3
  const friendStatus = hasManyParticipants
    ? `${connectedOthers}/${otherParticipants.length} others connected`
    : friend ? !friend.connected ? 'Friend disconnected' : friend.buffering ? 'Friend buffering' : 'Friend connected' : 'Waiting for friend'
  const friendStatusKind = hasManyParticipants
    ? connectedOthers === otherParticipants.length ? 'is-connected' : connectedOthers > 0 ? 'is-buffering' : 'is-disconnected'
    : friend ? !friend.connected ? 'is-disconnected' : friend.buffering ? 'is-buffering' : 'is-connected' : 'is-waiting'
  const inviteLink = createRoomInvitationUrl(window.location.origin, room.code)
  const pipSupported = typeof window !== 'undefined' && 'documentPictureInPicture' in window

  const openMiniWindow = useCallback(async () => {
    try {
      const pip = (window as DocumentPipWindow).documentPictureInPicture
      if (!pip) return
      const next = await pip.requestWindow({ width: 360, height: 440 })
      for (const sheet of document.styleSheets) {
        try { const css = Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n'); const style = next.document.createElement('style'); style.textContent = css; next.document.head.appendChild(style) }
        catch { if (sheet.href) { const link = next.document.createElement('link'); link.rel = 'stylesheet'; link.href = sheet.href; next.document.head.appendChild(link) } }
      }
      next.document.body.style.margin = '0'
      next.addEventListener('pagehide', () => setPipWindow(null), { once: true })
      setPipWindow(next)
    } catch { /* User or browser may block a PiP window. */ }
  }, [])

  async function toggleNotifications() {
    if (notificationsEnabled) { setNotificationsEnabled(false); return }
    if (!('Notification' in window)) return
    const permission = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission
    if (permission === 'granted') setNotificationsEnabled(true)
  }

  useEffect(() => {
    try { localStorage.setItem(NOTIFICATION_PREFERENCE_KEY, String(notificationsEnabled)); localStorage.setItem(HIDE_NOTIFICATION_TEXT_KEY, String(hideNotificationText)) } catch { /* storage is optional */ }
  }, [notificationsEnabled, hideNotificationText])

  useEffect(() => {
    if (!notificationsEnabled) { messages.forEach((message) => seenMessageIdsRef.current.add(message.id)); reactions.forEach((reaction) => seenReactionIdsRef.current.add(reaction.id)); return }
    const unavailable = document.visibilityState !== 'visible' || !document.hasFocus()
    const pipClosed = !pipWindow || pipWindow.closed
    if (!unavailable || !pipClosed || Notification.permission !== 'granted') { messages.forEach((message) => seenMessageIdsRef.current.add(message.id)); reactions.forEach((reaction) => seenReactionIdsRef.current.add(reaction.id)); return }
    const incomingMessages = messages.filter((message) => !seenMessageIdsRef.current.has(message.id) && message.senderId !== participantId)
    const incomingReactions = reactions.filter((reaction) => !seenReactionIdsRef.current.has(reaction.id) && reaction.senderId !== participantId)
    messages.forEach((message) => seenMessageIdsRef.current.add(message.id)); reactions.forEach((reaction) => seenReactionIdsRef.current.add(reaction.id))
    incomingMessages.forEach((message) => { const body = hideNotificationText && room.screenShare ? 'New message' : message.text; const notice = showNotification(`Message from ${message.senderNickname}`, { body, tag: `telecast-message-${message.id}` }); if (notice) notice.onclick = () => { window.focus(); notice.close() } })
    if (incomingReactions.length) {
      pendingReactionsRef.current.push(...incomingReactions)
      if (reactionNotificationTimerRef.current !== null) window.clearTimeout(reactionNotificationTimerRef.current)
      reactionNotificationTimerRef.current = window.setTimeout(() => {
        const grouped = pendingReactionsRef.current.splice(0)
        reactionNotificationTimerRef.current = null
        if (!grouped.length || document.visibilityState === 'visible' && document.hasFocus() || (pipWindow && !pipWindow.closed) || Notification.permission !== 'granted') return
        const counts = new Map<string, number>()
        grouped.forEach((reaction) => counts.set(reaction.emoji, (counts.get(reaction.emoji) ?? 0) + 1))
        const notice = showNotification('New reactions', { body: [...counts].map(([emoji, count]) => `${emoji} ×${count}`).join('  '), tag: `telecast-reactions-${room.id}` })
        if (notice) notice.onclick = () => { window.focus(); notice.close() }
      }, 450)
    }
  }, [messages, reactions, notificationsEnabled, pipWindow, participantId, room.id, room.screenShare, hideNotificationText])

  useEffect(() => {
    if (!pipSupported || pipWindow || !('mediaSession' in navigator)) return
    const mediaSession = navigator.mediaSession
    try {
      mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => { void openMiniWindow() })
    } catch {
      return
    }
    return () => {
      try { mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, null) } catch { /* Action is not supported by this browser. */ }
    }
  }, [openMiniWindow, pipSupported, pipWindow])

  useEffect(() => {
    function updateFullscreen() { setTheatre(document.fullscreenElement === roomElement.current) }
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => document.removeEventListener('fullscreenchange', updateFullscreen)
  }, [])

  useEffect(() => {
    try { window.localStorage.setItem(POPUP_PREFERENCE_KEY, String(messagePopupsEnabled)) } catch { /* storage is optional */ }
  }, [messagePopupsEnabled])

  useEffect(() => {
    const incoming = messages.filter((message) => {
      if (seenMessageIdsRef.current.has(message.id)) return false
      seenMessageIdsRef.current.add(message.id)
      return message.senderId !== participantId
    })
    if (!messagePopupsEnabled || incoming.length === 0) return
    const next = [...popupListRef.current, ...incoming].slice(-3)
    const nextIds = new Set(next.map((message) => message.id))
    for (const previous of popupListRef.current) {
      if (nextIds.has(previous.id)) continue
      const timer = popupTimersRef.current.get(previous.id)
      if (timer !== undefined) window.clearTimeout(timer)
      popupTimersRef.current.delete(previous.id)
    }
    popupListRef.current = next
    setMessagePopups(next)
    for (const message of incoming) {
      const timer = window.setTimeout(() => {
        popupTimersRef.current.delete(message.id)
        popupListRef.current = popupListRef.current.filter((item) => item.id !== message.id)
        setMessagePopups(popupListRef.current)
      }, 5_000)
      popupTimersRef.current.set(message.id, timer)
    }
  }, [messages, messagePopupsEnabled, participantId])

  useEffect(() => () => {
    for (const timer of popupTimersRef.current.values()) window.clearTimeout(timer)
    popupTimersRef.current.clear()
  }, [])

  function toggleMessagePopups() {
    const next = !messagePopupsEnabled
    setMessagePopupsEnabled(next)
    if (!next) {
      for (const timer of popupTimersRef.current.values()) window.clearTimeout(timer)
      popupTimersRef.current.clear()
      popupListRef.current = []
      setMessagePopups([])
    }
  }

  async function copyValue(kind: 'code' | 'link', value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(kind); window.setTimeout(() => setCopied(null), 1800) }
    catch { setCopied(null) }
  }
  async function shareInvite() {
    if (!navigator.share) return
    try { await navigator.share({ title: 'Join my TeleCast room', text: `Room code: ${room.code}`, url: inviteLink }) }
    catch (shareError) { if (shareError instanceof Error && shareError.name !== 'AbortError') setCopied(null) }
  }
  async function toggleTheatre() {
    const node = roomElement.current
    if (!node) return
    try {
      if (document.fullscreenElement === node) await document.exitFullscreen()
      else await node.requestFullscreen()
    } catch { setOpenError('Theatre mode is not available in this browser.') }
  }

  return <main ref={roomElement} className={`home-shell room-shell room-app${collapsed ? ' side-is-collapsed' : ''}${theatre ? ' is-theatre' : ''}`}>
    <header className="room-topbar">
      <Brand compact />
      <div className="room-topbar-info">
        <button className="room-code-chip" type="button" onClick={() => void copyValue('code', room.code)} title="Copy room code" aria-label={`Copy room code ${room.code}`}><span>ROOM</span><strong>{room.code}</strong>{copied === 'code' ? <Check size={14} /> : <Copy size={13} />}</button>
        <button className="room-top-action" type="button" onClick={() => void copyValue('link', inviteLink)} title="Copy invite link" aria-label="Copy invite link">{copied === 'link' ? <Check size={15} /> : <Link2 size={15} />}<span>Invite</span></button>
        {typeof navigator.share === 'function' && <button className="room-top-action share-top-action" type="button" onClick={() => void shareInvite()} title="Share invite" aria-label="Share invite"><Share2 size={15} /></button>}
        <div className="participant-menu-wrap">
          <button className={`room-top-action participant-trigger${participantsOpen ? ' is-active' : ''}`} type="button" onClick={() => setParticipantsOpen((value) => !value)} aria-expanded={participantsOpen} aria-label={`${room.participants.length} participants`}><UsersRound size={15} /><span>{room.participants.length}/{room.capacity}</span></button>
          {participantsOpen && <div className="participants-popover"><strong>In this room</strong>{room.participants.map((person) => <div className="participants-popover-row" key={person.id}><span className={`presence-dot ${person.connected ? 'online' : 'waiting'}`} /><span>{person.nickname}{person.id === participantId ? ' (you)' : ''}</span>{person.isHost && <small>HOST</small>}{isHost && person.id !== participantId && <button type="button" className="participant-remove-button" onClick={() => { if (window.confirm(`Remove ${person.nickname} from this room? They won't be able to rejoin.`)) void onRemoveParticipant(person.id).then((result) => { if (!result.ok) setOpenError(result.message) }) }} aria-label={`Remove ${person.nickname}`} title="Remove participant"><X size={13} /></button>}</div>)}{notices.slice(-2).map((notice) => <p className="room-popover-notice" key={notice.id}>{notice.nickname} {notice.kind === 'joined' ? 'joined' : notice.kind === 'left' ? 'left' : 'reconnected'}</p>)}</div>}
        </div>
        <div className={`connection-pill ${connectionState}`} aria-live="polite">{connectionState === 'reconnecting' ? <Skeleton className="connection-skeleton" /> : <span className="connection-dot" />}{connectionState === 'connected' ? 'Connected' : connectionState === 'reconnecting' ? 'Reconnecting' : 'Offline'}{connectionState === 'reconnecting' && <button type="button" className="connection-retry" onClick={onRetryConnection}>Retry</button>}</div>
        <span className={`friend-status ${friendStatusKind}`} aria-live="polite">{friendStatus}</span>
        <div className="ping-summary" title={hasManyParticipants ? `${connectedOthers} of ${otherParticipants.length} other participants connected; your ping ${myPingMs === null ? 'measuring' : `${myPingMs} ms`}` : `${friendStatus}; your ping ${myPingMs === null ? 'measuring' : `${myPingMs} ms`}; friend's ping ${friend?.pingMs === null || friend?.pingMs === undefined ? 'measuring' : `${friend.pingMs} ms`}`}><span className={`ping-value ${connectionState !== 'connected' || myPingMs === null ? 'is-measuring' : myPingMs < 100 ? 'is-good' : myPingMs <= 250 ? 'is-warn' : 'is-bad'}`}>{connectionState !== 'connected' ? 'You: offline' : `You: ${myPingMs === null ? 'measuring' : `${myPingMs} ms`}`}</span>{hasManyParticipants ? <span className={`ping-value ${connectedOthers === otherParticipants.length ? 'is-good' : 'is-warn'}`}>Peers: {connectedOthers}/{otherParticipants.length}</span> : <span className={`ping-value ${!friend?.connected ? friend ? 'is-bad' : 'is-measuring' : friend.pingMs === null ? 'is-measuring' : friend.pingMs < 100 ? 'is-good' : friend.pingMs <= 250 ? 'is-warn' : 'is-bad'}`}>{friend ? !friend.connected ? 'Friend: disconnected' : `Friend: ${friend.pingMs === null ? 'measuring' : `${friend.pingMs} ms`}` : 'Friend: waiting'}</span>}</div>
        {isHost && <button className="room-top-action close-top-action" type="button" disabled={busy} onClick={onClose} title="Close room" aria-label="Close room"><X size={15} /><span>Close</span></button>}
        <button className="room-top-action leave-top-action" type="button" disabled={busy} onClick={onLeave} title="Leave room" aria-label="Leave room"><DoorOpen size={15} /><span>Leave</span></button>
      </div>
    </header>
    <div className="room-workspace">
      <section className="room-stage-column" aria-label="Shared media">
        <div className={`room-media-stage${room.screenShare ? ' stage-is-sharing' : ''}${activePanel === 'youtube' ? ' stage-youtube-open' : ''}`}>
          <ScreenSharePanel room={room} participantId={participantId} signals={screenSignals} reactions={reactions} messagePopups={messagePopupsEnabled ? messagePopups : []} onStart={onStartScreenShare} onStop={onStopScreenShare} getIceServers={getScreenShareIceServers} sendSignal={sendScreenShareSignal} controlTarget={shareTarget} />
          {room.screenShare ? null : activePanel === 'youtube' ? <YouTubePlayer playback={playback} onLoadVideo={onLoadVideo} onCommand={onPlaybackCommand} onEnded={onPlaybackEnded} onBufferingChange={onBufferingChange} messagePopups={messagePopupsEnabled ? messagePopups : []} /> : <div className="room-idle-stage"><div className="idle-play-mark"><Play size={23} fill="currentColor" /></div><span className="panel-kicker">YOUR PRIVATE SCREEN</span><h1>Make it a movie night.</h1><p>{room.capacity === 2 ? 'Open YouTube together or share a screen with your friend.' : 'Open YouTube together or share a screen with everyone.'}</p><MessagePopups messages={messagePopupsEnabled ? messagePopups : []} /></div>}
          {openError && <p className="room-error stage-error" role="alert">{openError}</p>}
        </div>
      <div className="room-toolbar" aria-label="Room controls">
          {activePanel !== 'youtube' && <button className="toolbar-action primary-toolbar-action" type="button" onClick={() => { setOpenError(''); void onOpenYouTube().then((result) => { if (!result.ok) setOpenError(result.message) }) }} title="Open shared YouTube player"><Play size={16} fill="currentColor" /><span>Watch YouTube</span></button>}
          <span className="toolbar-portal-slot" ref={setShareTargetRef} />
          <span className="toolbar-portal-slot call-toolbar-slot" ref={setCallTargetRef} />
          <ReactionPicker compact onReact={(emoji) => { setReactionError(''); void onSendReaction(emoji).then((result) => { if (!result.ok) setReactionError(result.message) }) }} error={reactionError} />
          <button className={`toolbar-action popup-toggle${messagePopupsEnabled ? ' is-active' : ''}`} type="button" onClick={toggleMessagePopups} aria-label={messagePopupsEnabled ? 'Turn message popups off' : 'Turn message popups on'} aria-pressed={messagePopupsEnabled} title={messagePopupsEnabled ? 'Message popups on' : 'Message popups off'}>{messagePopupsEnabled ? <Bell size={16} /> : <BellOff size={16} />}<span>Popups {messagePopupsEnabled ? 'on' : 'off'}</span></button>
          <button className={`toolbar-action popup-toggle${notificationsEnabled ? ' is-active' : ''}`} type="button" onClick={() => void toggleNotifications()} aria-pressed={notificationsEnabled} title="Notifications" aria-label={notificationsEnabled ? 'Turn notifications off' : 'Turn notifications on'}><Bell size={16} /><span>Notifications {notificationsEnabled ? 'on' : 'off'}</span></button>
          {notificationsEnabled && <label className="toolbar-action"><input type="checkbox" checked={hideNotificationText} onChange={(event) => setHideNotificationText(event.target.checked)} />Hide text</label>}
          {pipSupported && !pipWindow && <button className="toolbar-action" type="button" onClick={() => void openMiniWindow()} title="Open mini window"><PictureInPicture2 size={16} /><span>Mini window</span></button>}
          <button className={`toolbar-action theatre-action${theatre ? ' is-active' : ''}`} type="button" onClick={() => void toggleTheatre()} title={theatre ? 'Exit theatre mode (Esc)' : 'Theatre mode'} aria-label={theatre ? 'Exit theatre mode' : 'Theatre mode'} aria-pressed={theatre}><Expand size={16} /><span>{theatre ? 'Exit theatre' : 'Theatre'}</span></button>
        </div>
      </section>
      <RoomSidePanel room={room} participantId={participantId} messages={messages} reactions={reactions} callSignals={callSignals} onSendChat={onSendChatMessage} typingNickname={typingNickname} onTypingChange={onTypingChange} getIceServers={onGetCallIceServers} sendSignal={onSendCallSignal} updateMediaState={onUpdateCallMediaState} controlsTarget={callTarget} miniTilesTarget={miniTilesTarget} collapsed={collapsed} onToggleCollapse={() => setCollapsed((value) => !value)} onAddQueue={onAddQueue} onRemoveQueue={onRemoveQueue} isHost={isHost} />
    </div>
    {pipWindow && createPortal(<main className="mini-window"><header><strong>TeleCast mini</strong><button type="button" onClick={() => window.focus()}>Return to TeleCast</button></header><div className="mini-ping">Ping <span className={myPingMs === null ? 'is-measuring' : myPingMs < 100 ? 'is-good' : myPingMs <= 250 ? 'is-warn' : 'is-bad'}>{myPingMs === null ? '…' : `${myPingMs} ms`}</span></div><div className="mini-controls"><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('telecast-mini-media', { detail: 'microphone' }))}>Mic</button><button type="button" onClick={() => window.dispatchEvent(new CustomEvent('telecast-mini-media', { detail: 'camera' }))}>Camera</button><button type="button" onClick={() => setMiniExpanded((value) => !value)}>{miniExpanded ? 'Compact' : 'Expand'}</button></div>{miniExpanded && <div className="mini-tiles" ref={setMiniTilesTarget} />}<ol className="mini-messages">{messages.slice(-8).map((message) => <li key={message.id}><strong>{message.senderNickname}</strong> {message.text}</li>)}{reactions.slice(-5).map((reaction) => <li key={reaction.id}><strong>{reaction.senderNickname}</strong> {reaction.emoji}</li>)}</ol>{miniExpanded && <><form onSubmit={(event) => { event.preventDefault(); if (miniDraft.trim()) void onSendChatMessage(miniDraft).then((result) => { if (result.ok) setMiniDraft('') }) }}><input aria-label="Write a chat message" value={miniDraft} onChange={(event) => setMiniDraft(event.target.value)} placeholder="Message" /><button type="submit">Send</button></form><div className="mini-reactions">{REACTION_OPTIONS.map((emoji) => <button key={emoji} type="button" onClick={() => void onSendReaction(emoji)}>{emoji}</button>)}</div></>}</main>, pipWindow.document.body)}
    {error && <div className="room-shell-error" role="alert"><span>{error}</span>{connectionState === 'reconnecting' && <button type="button" onClick={onRetryConnection}>Retry</button>}</div>}
  </main>
}
