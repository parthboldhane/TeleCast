export type RoomParticipant = {
  id: string
  nickname: string
  isHost: boolean
  connected: boolean
}

export type RoomSnapshot = {
  id: string
  code: string
  capacity: number
  createdAt: number
  participants: RoomParticipant[]
  playback: PlaybackState
  activePanel: 'room' | 'youtube'
}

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
  | 'invalid-room-code'
  | 'invalid-room-id'
  | 'room-invalid'
  | 'room-expired'
  | 'room-closed'
  | 'room-full'
  | 'invalid-video-url'
  | 'invalid-playback-command'
  | 'not-room-member'
  | 'already-in-room'
  | 'participant-already-connected'
  | 'not-host'
  | 'too-many-attempts'
  | 'server-error'

export type RoomResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: RoomErrorCode; message: string } }
