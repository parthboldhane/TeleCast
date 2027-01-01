import { useEffect, useRef, useState } from 'react'
import { MessageCircle, PanelRightClose, PanelRightOpen, UsersRound, ListVideo, Plus, Trash2 } from 'lucide-react'
import type { CallSignalMessage, ChatMessage, ParticipantMediaState, ReactionEvent, RoomSnapshot } from '../types/rooms'
import { ChatPanel } from './ChatPanel'
import { ReactionLayer } from './ReactionLayer'
import { VoiceVideoCall } from './VoiceVideoCall'

type RoomSidePanelProps = {
  room: RoomSnapshot
  participantId: string
  messages: ChatMessage[]
  reactions: ReactionEvent[]
  callSignals: CallSignalMessage[]
  onSendChat: (text: string) => Promise<{ ok: true } | { ok: false; message: string }>
  getIceServers: () => Promise<{ urls: string[]; username?: string; credential?: string }[]>
  sendSignal: (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit) => Promise<boolean>
  updateMediaState: (state: ParticipantMediaState) => Promise<boolean>
  controlsTarget: HTMLElement | null
  miniTilesTarget?: HTMLElement | null
  collapsed: boolean
  onToggleCollapse: () => void
  onAddQueue: (url: string) => Promise<{ ok: true } | { ok: false; message: string }>
  onRemoveQueue: (itemId: string) => Promise<{ ok: true } | { ok: false; message: string }>
  typingNickname: string | null
  onTypingChange: (isTyping: boolean) => void
  isHost: boolean
}

export function RoomSidePanel(props: RoomSidePanelProps) {
  const [tab, setTab] = useState<'chat' | 'queue'>('chat')
  const [unread, setUnread] = useState(0)
  const seen = useRef(new Set(props.messages.map((message) => message.id)))
  const [queueUrl, setQueueUrl] = useState('')
  const [queueError, setQueueError] = useState('')
  useEffect(() => {
    let incoming = 0
    for (const message of props.messages) {
      if (seen.current.has(message.id)) continue
      seen.current.add(message.id)
      if (message.senderId !== props.participantId) incoming += 1
    }
    if (props.collapsed || tab !== 'chat') setUnread((count) => count + incoming)
    else setUnread(0)
  }, [props.messages, props.participantId, props.collapsed, tab])

  return <aside className={`room-side-panel${props.room.participants.length >= 3 ? ' has-many-participants' : ''}${props.collapsed ? ' is-collapsed' : ''}`} aria-label="Room side panel">
    <button className="side-panel-collapse" type="button" onClick={props.onToggleCollapse} aria-label={props.collapsed ? 'Expand side panel' : 'Collapse side panel'} title={props.collapsed ? 'Expand panel' : 'Collapse panel'}>
      {props.collapsed ? <PanelRightOpen size={17} /> : <PanelRightClose size={17} />}
      {props.collapsed && unread > 0 && <span className="side-unread">{unread > 99 ? '99+' : unread}</span>}
    </button>
    <div className="side-panel-content" hidden={props.collapsed}>
      <div className="side-call-area">
        <VoiceVideoCall room={props.room} participantId={props.participantId} signals={props.callSignals} getIceServers={props.getIceServers} sendSignal={props.sendSignal} updateMediaState={props.updateMediaState} controlsTarget={props.controlsTarget} miniTilesTarget={props.miniTilesTarget} />
      </div>
      <div className="side-tabs" role="tablist" aria-label="Room panel">
        <button id="chat-title" type="button" role="tab" aria-selected={tab === 'chat'} className={tab === 'chat' ? 'is-active' : ''} onClick={() => { setTab('chat'); setUnread(0) }}><MessageCircle size={15} /> Chat{tab !== 'chat' && unread > 0 ? ` (${unread})` : ''}</button>
        <button type="button" role="tab" aria-selected={tab === 'queue'} className={tab === 'queue' ? 'is-active' : ''} onClick={() => setTab('queue')}><ListVideo size={15} /> Queue</button>
      </div>
      {tab === 'chat' ? <ChatPanel messages={props.messages} participantId={props.participantId} onSend={props.onSendChat} typingNickname={props.typingNickname} onTypingChange={props.onTypingChange} embedded /> : <section className="queue-panel" aria-label="Video queue">
        <form className="queue-form" onSubmit={(event) => { event.preventDefault(); if (!queueUrl.trim()) return; setQueueError(''); void props.onAddQueue(queueUrl.trim()).then((result) => { if (result.ok) setQueueUrl(''); else setQueueError(result.message) }) }}>
          <label className="sr-only" htmlFor="queue-url">YouTube URL to add to queue</label><input id="queue-url" type="url" value={queueUrl} maxLength={2048} onChange={(event) => setQueueUrl(event.target.value)} placeholder="Paste YouTube link" />
          <button type="submit" aria-label="Add video to queue" disabled={!queueUrl.trim() || props.room.queue.length >= 20}><Plus size={16} /></button>
        </form>
        <div className="queue-count">{props.room.queue.length} / 20 queued</div>
        {queueError && <p className="queue-error" role="alert">{queueError}</p>}
        <ol className="queue-list">{props.room.queue.length === 0 && <li className="queue-empty"><ListVideo size={20} /><span>Queue is empty. Add a video to play next.</span></li>}{props.room.queue.map((item, index) => <li key={item.id}><span className="queue-index">{index + 1}</span><span className="queue-item-copy"><strong>{item.videoId}</strong><small>Added by {item.nickname}</small></span><button type="button" title="Remove from queue" aria-label={`Remove video ${index + 1} from queue`} onClick={() => void props.onRemoveQueue(item.id)}><Trash2 size={14} /></button></li>)}</ol>
      </section>}
    </div>
    {!props.room.screenShare && <div className="panel-reaction-float"><ReactionLayer reactions={props.reactions} /></div>}
    {props.collapsed && <div className="collapsed-panel-mark" title={`${props.room.participants.length} participants`}><UsersRound size={16} /><span>{props.room.participants.length}</span></div>}
  </aside>
}
