import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronUp, MessageCircle, Send } from 'lucide-react'
import type { ChatMessage } from '../types/rooms'

type ChatPanelProps = {
  messages: ChatMessage[]
  participantId: string
  onSend: (text: string) => Promise<{ ok: true } | { ok: false; message: string }>
  embedded?: boolean
  typingNickname?: string | null
  onTypingChange?: (isTyping: boolean) => void
}

export function ChatPanel({ messages, participantId, onSend, embedded = false, typingNickname = null, onTypingChange }: ChatPanelProps) {
  const [collapsed, setCollapsed] = useState(false)
  const [unread, setUnread] = useState(0)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const seenIds = useRef(new Set(messages.map((message) => message.id)))
  const messagesRef = useRef<HTMLOListElement>(null)
  const typingRef = useRef(false)

  useEffect(() => {
    if (draft.trim() && !typingRef.current) { typingRef.current = true; onTypingChange?.(true) }
    if (!draft.trim() && typingRef.current) { typingRef.current = false; onTypingChange?.(false) }
    if (!draft.trim()) return
    const timer = window.setTimeout(() => { typingRef.current = false; onTypingChange?.(false) }, 2_800)
    return () => window.clearTimeout(timer)
  }, [draft, onTypingChange])

  useEffect(() => () => { if (typingRef.current) onTypingChange?.(false) }, [onTypingChange])

  useEffect(() => {
    let incoming = 0
    for (const message of messages) {
      if (seenIds.current.has(message.id)) continue
      seenIds.current.add(message.id)
      if (message.senderId !== participantId) incoming += 1
    }
    if (seenIds.current.size > 200) {
      const keep = messages.slice(-100).map((message) => message.id)
      seenIds.current = new Set(keep)
    }
    if (collapsed && incoming > 0) setUnread((count) => count + incoming)
    // Scroll only the message list. scrollIntoView can also scroll the page or
    // room shell when this component is inside a constrained panel.
    if (!collapsed && messagesRef.current) messagesRef.current.scrollTo({ top: messagesRef.current.scrollHeight, behavior: 'smooth' })
  }, [collapsed, messages, participantId])

  async function send(event?: FormEvent) {
    event?.preventDefault()
    if (sending || !draft.trim()) return
    setSending(true)
    setError('')
    const result = await onSend(draft)
    if (result.ok) { setDraft(''); typingRef.current = false; onTypingChange?.(false) }
    else setError(result.message)
    setSending(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send()
    }
  }

  return (
    <section className={`chat-panel${collapsed ? ' is-collapsed' : ''}${embedded ? ' chat-panel-embedded' : ''}`} aria-labelledby="chat-title">
      {!embedded && <div className="chat-panel-heading">
        <div className="chat-heading-copy"><MessageCircle size={17} aria-hidden="true" /><div><span className="panel-kicker">ROOM CONVERSATION</span><h2 id="chat-title">Chat</h2></div></div>
        <button className="chat-collapse-button" type="button" aria-expanded={!collapsed} aria-controls="chat-content" onClick={() => { setCollapsed((value) => !value); setUnread(0) }}>
          {collapsed && unread > 0 && <span className="chat-unread-count" aria-label={`${unread} unread messages`}>{unread > 99 ? '99+' : unread}</span>}
          {collapsed ? <><span>Open chat</span><ChevronDown size={16} /></> : <><span>Collapse</span><ChevronUp size={16} /></>}
        </button>
      </div>}
      <div id="chat-content" className="chat-content" hidden={collapsed}>
        <ol ref={messagesRef} className="chat-messages" aria-live="polite" aria-relevant="additions text">
          {messages.length === 0 && <li className="chat-empty">Your room conversation starts here.</li>}
          {messages.map((message) => {
            const mine = message.senderId === participantId
            return <li key={message.id} className={`chat-message${mine ? ' mine' : ''}`}>
              <div className="chat-message-meta"><strong>{mine ? 'You' : message.senderNickname}</strong><time dateTime={new Date(message.createdAt).toISOString()}>{new Date(message.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time></div>
              <p>{message.text}</p>
            </li>
          })}
        </ol>
        {typingNickname && <p className="chat-typing" aria-live="polite"><span />{typingNickname} is typing…</p>}
        <form className="chat-compose" onSubmit={(event) => void send(event)}>
          <label className="sr-only" htmlFor="chat-message">Write a message</label>
          <textarea id="chat-message" rows={2} maxLength={500} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} placeholder="Write a message… (Enter to send)" />
          <button className="chat-send-button" type="submit" disabled={sending || !draft.trim()} aria-label="Send message"><Send size={16} /></button>
        </form>
        <div className="chat-compose-footer"><span>Shift + Enter for a new line</span><span>{Array.from(draft).length}/500</span></div>
        {error && <p className="chat-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}
