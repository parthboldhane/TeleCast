export type RoomParticipant = {
  id: string
  nickname: string
  isHost: boolean
  connected: boolean
  mediaState: ParticipantMediaState
  pingMs: number | null
  buffering: boolean
}

export type QueueItem = { id: string; videoId: string; url: string; addedBy: string; nickname: string; createdAt: number }

export type ParticipantMediaState = { microphone: boolean; camera: boolean }
export type RoomCapacity = 2 | 5

export type RoomSnapshot = {
  id: string
  code: string
  capacity: number
  createdAt: number
  participants: RoomParticipant[]
  playback: PlaybackState
  activePanel: 'room' | 'youtube'
  screenShare: ScreenShareState | null
  messages: ChatMessage[]
  queue: QueueItem[]
}

export type ChatMessage = {
  id: string
  senderId: string
  senderNickname: string
  text: string
  createdAt: number
}

export type ReactionEmoji = '😱' | '👻' | '😨' | '😂' | '❤️' | '😭' | '😮' | '👏' | '🔥'

export type ReactionEvent = {
  id: string
  roomId: string
  senderId: string
  senderNickname: string
  emoji: ReactionEmoji
  createdAt: number
}

export type ScreenShareState = {
  sharerId: string
  startedAt: number
}

export type ScreenShareSignalMessage = {
  roomId: string
  signalId: string
  fromParticipantId: string
  signal: RTCSessionDescriptionInit | RTCIceCandidateInit
}

export type CallSignalMessage = ScreenShareSignalMessage

export type PlaybackState = {
  videoId: string | null
  playing: boolean
  position: number
  updatedAt: number
  serverNow: number
  version: number
}

export type RoomNotice = {
  id: string
  kind: 'joined' | 'left' | 'reconnected'
  nickname: string
  createdAt: number
}

export type RoomErrorCode =
  | 'invalid-nickname'
  | 'invalid-participant-id'
  | 'invalid-room-capacity'
  | 'invalid-room-code'
  | 'invalid-room-id'
  | 'room-invalid'
  | 'room-expired'
  | 'room-closed'
  | 'room-full'
  | 'invalid-video-url'
  | 'invalid-playback-command'
  | 'invalid-screen-share-signal'
  | 'invalid-chat-message'
  | 'chat-rate-limited'
  | 'invalid-reaction'
  | 'reaction-rate-limited'
  | 'invalid-call-signal'
  | 'invalid-media-state'
  | 'screen-share-active'
  | 'screen-share-inactive'
  | 'not-room-member'
  | 'already-in-room'
  | 'participant-already-connected'
  | 'not-host'
  | 'too-many-attempts'
  | 'server-error'
  | 'queue-full'
  | 'queue-rate-limited'
  | 'participant-removed'

export type RoomResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: RoomErrorCode; message: string } }
