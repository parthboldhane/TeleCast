import type { ChatMessage } from '../types/rooms'

type MessagePopup = Pick<ChatMessage, 'id' | 'senderNickname' | 'text'>

type MessagePopupsProps = {
  messages: MessagePopup[]
  overlay?: boolean
}

export function MessagePopups({ messages, overlay = false }: MessagePopupsProps) {
  if (messages.length === 0) return null
  return <div className={`message-popup-stack${overlay ? ' is-overlay' : ''}`} aria-live="off" aria-label="New messages">
    {messages.map((message) => <article className="message-popup" key={message.id} role="status">
      <strong>{message.senderNickname}</strong>
      <p title={message.text}>{message.text}</p>
    </article>)}
  </div>
}
