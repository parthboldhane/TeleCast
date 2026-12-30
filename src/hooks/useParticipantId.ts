import { useState } from 'react'

const STORAGE_KEY = 'telecast.participantId'

function makeParticipantId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function readOrCreateParticipantId(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)) return saved
    const next = makeParticipantId()
    window.localStorage.setItem(STORAGE_KEY, next)
    return next
  } catch {
    return makeParticipantId()
  }
}

export function useParticipantId() {
  const [participantId] = useState(readOrCreateParticipantId)
  return participantId
}
