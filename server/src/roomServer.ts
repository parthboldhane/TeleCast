import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { createServer as createHttpServer } from 'node:http'
import cors from 'cors'
import express from 'express'
import { Server } from 'socket.io'
import type { Socket } from 'socket.io'
import { parseYouTubeVideoId } from './youtube.js'

const NICKNAME_MAX_LENGTH = 32
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const ROOM_CODE_LENGTH = 8
const DEFAULT_ROOM_CAPACITY = 2
const DEFAULT_EMPTY_ROOM_TTL_MS = 30 * 60 * 1000
const DEFAULT_RECONNECT_GRACE_MS = 15 * 1000
const HISTORY_TTL_MS = 60 * 60 * 1000
const JOIN_ATTEMPT_WINDOW_MS = 60 * 1000
const MAX_JOIN_ATTEMPTS_PER_SOCKET = 12
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
type IceServerConfig = { urls: string[]; username?: string; credential?: string }

export type Participant = {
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

export type RoomSnapshot = {
  id: string
  code: string
  capacity: number
  createdAt: number
  participants: Participant[]
  playback: PlaybackState
  activePanel: 'room' | 'youtube'
  screenShare: ScreenShareState | null
  messages: ChatMessage[]
  queue: QueueItem[]
}

export type ChatMessage = { id: string; senderId: string; senderNickname: string; text: string; createdAt: number }
export type ReactionEmoji = '😱' | '👻' | '😨' | '😂' | '❤️' | '😭' | '😮' | '👏' | '🔥'
export type ReactionEvent = { id: string; roomId: string; senderId: string; senderNickname: string; emoji: ReactionEmoji; createdAt: number }
export type CallSignalMessage = { roomId: string; signalId: string; fromParticipantId: string; signal: unknown }

export type ScreenShareState = {
  sharerId: string
  startedAt: number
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
  | 'queue-full'
  | 'queue-rate-limited'
  | 'participant-removed'
  | 'server-error'

export type RoomResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: RoomErrorCode; message: string } }

type ServerParticipant = {
  id: string
  nickname: string
  socketId: string | null
  connected: boolean
  mediaState: ParticipantMediaState
  pingMs: number | null
  buffering: boolean
  disconnectTimer?: NodeJS.Timeout
}

type ServerRoom = {
  id: string
  code: string
  hostParticipantId: string
  hostTokenHash: Buffer
  capacity: number
  createdAt: number
  participants: Map<string, ServerParticipant>
  emptySince: number | null
  playback: PlaybackState
  activePanel: 'room' | 'youtube'
  screenShare: ScreenShareState | null
  messages: ChatMessage[]
  queue: QueueItem[]
  removedIds: Set<string>
  emptyTimer?: NodeJS.Timeout
}

type RoomHistoryStatus = 'closed' | 'expired'
type Ack<T> = (result: RoomResult<T>) => void

export type RoomServerOptions = {
  allowedOrigins?: string[]
  emptyRoomTtlMs?: number
  reconnectGraceMs?: number
  chatRateLimitMax?: number
  chatRateLimitWindowMs?: number
  queueRateLimitMax?: number
  queueRateLimitWindowMs?: number
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isRtcSignal(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (value.type === 'offer' || value.type === 'answer') {
    return typeof value.sdp === 'string' && value.sdp.length > 0 && value.sdp.length <= 10_000
  }
  if (typeof value.candidate !== 'string' || value.candidate.length > 4_096) return false
  if (value.sdpMid !== undefined && value.sdpMid !== null && (typeof value.sdpMid !== 'string' || value.sdpMid.length > 256)) return false
  if (value.sdpMLineIndex !== undefined && value.sdpMLineIndex !== null && (!Number.isInteger(value.sdpMLineIndex) || Number(value.sdpMLineIndex) < 0)) return false
  if (value.usernameFragment !== undefined && value.usernameFragment !== null && (typeof value.usernameFragment !== 'string' || value.usernameFragment.length > 256)) return false
  return true
}

function getIceServers(): IceServerConfig[] {
  const servers: IceServerConfig[] = [{ urls: ['stun:stun.l.google.com:19302'] }]
  const urls = (process.env.TURN_URLS ?? '').split(',').map((url) => url.trim()).filter(Boolean)
  const username = process.env.TURN_USERNAME?.trim()
  const credential = process.env.TURN_CREDENTIAL?.trim()
  if (urls.length > 0 && username && credential) servers.push({ urls, username, credential })
  return servers
}

function parseIdentity(value: unknown): { participantId: string; nickname: string } | null {
  if (!isRecord(value) || typeof value.participantId !== 'string' || typeof value.nickname !== 'string') return null
  const participantId = value.participantId
  const nickname = value.nickname.trim()
  if (!UUID_PATTERN.test(participantId)) return null
  if (!nickname || nickname.length > NICKNAME_MAX_LENGTH || /\p{Cc}/u.test(nickname)) return null
  return { participantId: participantId.toLowerCase(), nickname }
}

function identityErrorCode(value: unknown): 'invalid-nickname' | 'invalid-participant-id' {
  return isRecord(value) && typeof value.participantId === 'string' && UUID_PATTERN.test(value.participantId)
    ? 'invalid-nickname'
    : 'invalid-participant-id'
}

function failure<T>(code: RoomErrorCode, message: string): RoomResult<T> {
  return { ok: false, error: { code, message } }
}

function success<T>(data: T): RoomResult<T> {
  return { ok: true, data }
}

function makeRoomCode(): string {
  const bytes = randomBytes(ROOM_CODE_LENGTH)
  return Array.from(bytes, (byte) => ROOM_CODE_ALPHABET[byte % ROOM_CODE_ALPHABET.length]).join('')
}

function hashHostToken(token: string): Buffer {
  return createHash('sha256').update(token).digest()
}

function tokenMatches(room: ServerRoom, candidate: string): boolean {
  const digest = hashHostToken(candidate)
  return digest.length === room.hostTokenHash.length && timingSafeEqual(digest, room.hostTokenHash)
}

function snapshot(room: ServerRoom): RoomSnapshot {
  return {
    id: room.id,
    code: room.code,
    capacity: room.capacity,
    createdAt: room.createdAt,
    playback: playbackSnapshot(room.playback),
    activePanel: room.activePanel,
    screenShare: room.screenShare,
    messages: room.messages.map((message) => ({ ...message })),
    queue: room.queue.map((item) => ({ ...item })),
    participants: [...room.participants.values()].map((participant) => ({
      id: participant.id,
      nickname: participant.nickname,
      isHost: participant.id === room.hostParticipantId,
      connected: participant.connected,
      mediaState: { ...participant.mediaState },
      pingMs: participant.pingMs,
      buffering: participant.buffering,
    })),
  }
}

function playbackSnapshot(state: PlaybackState, now = Date.now()): PlaybackState {
  return {
    ...state,
    position: state.videoId && state.playing ? state.position + Math.max(0, now - state.updatedAt) / 1000 : state.position,
    updatedAt: now,
    serverNow: now,
  }
}

export function createRoomServer(options: RoomServerOptions = {}) {
  const allowedOrigins = new Set(
    options.allowedOrigins ?? (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((origin) => origin.trim()).filter(Boolean),
  )
  const emptyRoomTtlMs = options.emptyRoomTtlMs ?? positiveInteger(process.env.ROOM_EMPTY_TTL_MS, DEFAULT_EMPTY_ROOM_TTL_MS)
  const reconnectGraceMs = options.reconnectGraceMs ?? positiveInteger(process.env.ROOM_RECONNECT_GRACE_MS, DEFAULT_RECONNECT_GRACE_MS)
  const chatRateLimitMax = options.chatRateLimitMax ?? 5
  const chatRateLimitWindowMs = options.chatRateLimitWindowMs ?? 5_000
  const queueRateLimitMax = options.queueRateLimitMax ?? 8
  const queueRateLimitWindowMs = options.queueRateLimitWindowMs ?? 5_000
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '8kb' }))
  app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)) }))
  app.get('/health', (_request, response) => response.json({ status: 'ok' }))

  const httpServer = createHttpServer(app)
  const io = new Server(httpServer, {
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: [...allowedOrigins], methods: ['GET', 'POST'], credentials: false },
    allowRequest: (request, callback) => {
      const origin = request.headers.origin
      callback(null, typeof origin === 'string' && allowedOrigins.has(origin))
    },
  })
  const roomsById = new Map<string, ServerRoom>()
  const roomsByCode = new Map<string, ServerRoom>()
  const roomHistory = new Map<string, { status: RoomHistoryStatus; expiresAt: number }>()
  const joinAttempts = new Map<string, { startedAt: number; count: number }>()
  const chatAttempts = new Map<string, number[]>()
  const reactionAttempts = new Map<string, number[]>()
  const queueAttempts = new Map<string, number[]>()
  const pingAttempts = new Map<string, number>()
  const pingMeasureAttempts = new Map<string, number>()
  const bufferingAttempts = new Map<string, number>()
  const typingTimers = new Map<string, NodeJS.Timeout>()
  const typingRate = new Map<string, number>()

  function cleanHistory(now = Date.now()) {
    for (const [key, entry] of roomHistory) if (entry.expiresAt <= now) roomHistory.delete(key)
  }

  function addHistory(room: ServerRoom, status: RoomHistoryStatus) {
    const entry = { status, expiresAt: Date.now() + HISTORY_TTL_MS }
    roomHistory.set(room.id, entry)
    roomHistory.set(room.code, entry)
  }

  function getHistoryError(key: string): RoomResult<never> | null {
    cleanHistory()
    const history = roomHistory.get(key)
    if (!history) return null
    return history.status === 'closed'
      ? failure('room-closed', 'This room has been closed by its host.')
      : failure('room-expired', 'This room has expired because it was empty.')
  }

  function emitState(room: ServerRoom) {
    io.to(room.id).emit('room:state', snapshot(room))
  }

  function emitNotice(room: ServerRoom, kind: RoomNotice['kind'], nickname: string) {
    const notice: RoomNotice = { id: randomUUID(), kind, nickname, createdAt: Date.now() }
    io.to(room.id).emit('room:notice', notice)
  }

  function clearParticipantTimer(participant: ServerParticipant) {
    if (participant.disconnectTimer) clearTimeout(participant.disconnectTimer)
    participant.disconnectTimer = undefined
  }

  function removeRoom(room: ServerRoom, status: RoomHistoryStatus) {
    if (room.emptyTimer) clearTimeout(room.emptyTimer)
    for (const participant of room.participants.values()) clearParticipantTimer(participant)
    addHistory(room, status)
    roomsById.delete(room.id)
    roomsByCode.delete(room.code)
    for (const key of chatAttempts.keys()) if (key.startsWith(`${room.id}:`)) chatAttempts.delete(key)
    for (const key of reactionAttempts.keys()) if (key.startsWith(`${room.id}:`)) reactionAttempts.delete(key)
    for (const key of queueAttempts.keys()) if (key.startsWith(`${room.id}:`)) queueAttempts.delete(key)
    for (const key of pingAttempts.keys()) if (key.startsWith(`${room.id}:`)) pingAttempts.delete(key)
    for (const key of pingMeasureAttempts.keys()) if (key.startsWith(`${room.id}:`)) pingMeasureAttempts.delete(key)
    for (const key of bufferingAttempts.keys()) if (key.startsWith(`${room.id}:`)) bufferingAttempts.delete(key)
    for (const key of typingRate.keys()) if (key.startsWith(`${room.id}:`)) typingRate.delete(key)
    for (const [key, timer] of typingTimers) if (key.startsWith(`${room.id}:`)) { clearTimeout(timer); typingTimers.delete(key) }
  }

  function expireRoom(room: ServerRoom) {
    if (!roomsById.has(room.id)) return
    io.to(room.id).emit('room:closed', { code: room.code, reason: 'expired' as const })
    removeRoom(room, 'expired')
  }

  function scheduleEmptyExpiry(room: ServerRoom) {
    if (room.participants.size !== 0) return
    room.emptySince = Date.now()
    room.emptyTimer = setTimeout(() => expireRoom(room), emptyRoomTtlMs)
    room.emptyTimer.unref()
  }

  function findRoomByCode(code: string): RoomResult<ServerRoom> {
    cleanHistory()
    const room = roomsByCode.get(code)
    if (!room) {
      return getHistoryError(code) ?? failure('room-invalid', 'We could not find an active room with that code.')
    }
    if (room.emptySince !== null && Date.now() - room.emptySince >= emptyRoomTtlMs) {
      expireRoom(room)
      return failure('room-expired', 'This room has expired because it was empty.')
    }
    return success(room)
  }

  function removeParticipant(room: ServerRoom, participant: ServerParticipant) {
    clearParticipantTimer(participant)
    const typingKey = `${room.id}:${participant.id}`
    const typingTimer = typingTimers.get(typingKey)
    if (typingTimer) clearTimeout(typingTimer)
    typingTimers.delete(typingKey)
    typingRate.delete(typingKey)
    io.to(room.id).emit('chat:typing', { participantId: participant.id, nickname: participant.nickname, isTyping: false })
    if (room.screenShare?.sharerId === participant.id) room.screenShare = null
    room.participants.delete(participant.id)
    emitNotice(room, 'left', participant.nickname)
    emitState(room)
    if (room.participants.size === 0) scheduleEmptyExpiry(room)
  }

  function canAttemptJoin(socket: Socket): boolean {
    const now = Date.now()
    const current = joinAttempts.get(socket.id)
    if (!current || now - current.startedAt >= JOIN_ATTEMPT_WINDOW_MS) {
      joinAttempts.set(socket.id, { startedAt: now, count: 1 })
      return true
    }
    if (current.count >= MAX_JOIN_ATTEMPTS_PER_SOCKET) return false
    current.count += 1
    return true
  }

  function findPlaybackRoom(socket: Socket, input: unknown): RoomResult<ServerRoom> {
    if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.participantId !== 'string' || !UUID_PATTERN.test(input.participantId)) {
      return failure('invalid-playback-command', 'Playback request is missing valid room or participant details.')
    }
    const roomId = input.roomId
    const participantId = input.participantId.toLowerCase()
    const room = roomsById.get(roomId)
    if (!room) return getHistoryError(roomId) ?? failure('room-invalid', 'This room is no longer available.')
    const participant = room.participants.get(participantId)
    if (socket.data.roomId !== room.id || socket.data.participantId !== participantId || !participant?.connected || participant.socketId !== socket.id) {
      return failure('not-room-member', 'Join this room before changing its playback.')
    }
    return success(room)
  }

  io.on('connection', (socket) => {
    socket.on('room:create', (input: unknown, ack?: Ack<{ room: RoomSnapshot; hostToken: string }>) => {
      const identity = parseIdentity(input)
      if (!identity) {
        const code = identityErrorCode(input)
        return ack?.(failure(code, code === 'invalid-nickname' ? 'Enter a valid nickname up to 32 characters long.' : 'A valid participant ID is required.'))
      }
      if (socket.data.roomId) return ack?.(failure('already-in-room', 'Leave your current room before creating another.'))
      const requestedCapacity = isRecord(input) && Object.prototype.hasOwnProperty.call(input, 'capacity') ? input.capacity : DEFAULT_ROOM_CAPACITY
      if (requestedCapacity !== 2 && requestedCapacity !== 5) return ack?.(failure('invalid-room-capacity', 'Choose a room size of 2 or 5 people.'))
      const capacity = requestedCapacity

      let code = makeRoomCode()
      cleanHistory()
      while (roomsByCode.has(code) || roomHistory.has(code)) code = makeRoomCode()
      const hostToken = randomBytes(32).toString('base64url')
      const room: ServerRoom = {
        id: randomUUID(),
        code,
        hostParticipantId: identity.participantId,
        hostTokenHash: hashHostToken(hostToken),
        capacity,
        createdAt: Date.now(),
        participants: new Map(),
        emptySince: null,
        playback: { videoId: null, playing: false, position: 0, updatedAt: Date.now(), serverNow: Date.now(), version: 0 },
        activePanel: 'room',
        screenShare: null,
        messages: [],
        queue: [],
        removedIds: new Set(),
      }
      const participant: ServerParticipant = { id: identity.participantId, nickname: identity.nickname, socketId: socket.id, connected: true, mediaState: { microphone: false, camera: false }, pingMs: null, buffering: false }
      room.participants.set(participant.id, participant)
      roomsById.set(room.id, room)
      roomsByCode.set(room.code, room)
      socket.join(room.id)
      socket.data.roomId = room.id
      socket.data.participantId = participant.id
      ack?.(success({ room: snapshot(room), hostToken }))
      emitNotice(room, 'joined', participant.nickname)
      emitState(room)
    })

    socket.on('room:join', (input: unknown, ack?: Ack<{ room: RoomSnapshot }>) => {
      if (!canAttemptJoin(socket)) return ack?.(failure('too-many-attempts', 'Too many room-code attempts. Wait a minute and try again.'))
      if (!isRecord(input) || typeof input.roomCode !== 'string') return ack?.(failure('invalid-room-code', 'Enter a valid room code.'))
      const code = input.roomCode.trim().toUpperCase()
      if (!/^[A-HJ-NP-Z2-9]{8}$/.test(code)) return ack?.(failure('invalid-room-code', 'Room codes are 8 letters or numbers.'))
      const identity = parseIdentity(input)
      if (!identity) {
        const code = identityErrorCode(input)
        return ack?.(failure(code, code === 'invalid-nickname' ? 'Enter a valid nickname up to 32 characters long.' : 'A valid participant ID is required.'))
      }
      const result = findRoomByCode(code)
      if (!result.ok) return ack?.(result)
      const room = result.data
      if (room.removedIds.has(identity.participantId)) return ack?.(failure('participant-removed', 'The host removed this participant from the room.'))
      if (socket.data.roomId && socket.data.roomId !== room.id) return ack?.(failure('already-in-room', 'Leave your current room before joining another.'))

      const existingParticipant = room.participants.get(identity.participantId)
      const reconnecting = existingParticipant !== undefined
      if (!existingParticipant && room.participants.size >= room.capacity) return ack?.(failure('room-full', 'This room is full.'))
      if (room.emptyTimer) clearTimeout(room.emptyTimer)
      room.emptyTimer = undefined
      room.emptySince = null
      let participant: ServerParticipant
      if (existingParticipant) {
        const replacedSocketId = existingParticipant.connected && existingParticipant.socketId !== socket.id ? existingParticipant.socketId : null
        clearParticipantTimer(existingParticipant)
        existingParticipant.nickname = identity.nickname
        existingParticipant.socketId = socket.id
        existingParticipant.connected = true
        existingParticipant.mediaState = { microphone: false, camera: false }
        existingParticipant.pingMs = null
        existingParticipant.buffering = false
        participant = existingParticipant
        if (replacedSocketId) {
          const replacedSocket = io.sockets.sockets.get(replacedSocketId)
          if (replacedSocket) {
            replacedSocket.emit('room:session-replaced', { code: room.code })
            replacedSocket.data.roomId = undefined
            replacedSocket.data.participantId = undefined
            void replacedSocket.leave(room.id)
            replacedSocket.disconnect(true)
          }
        }
      } else {
        participant = { id: identity.participantId, nickname: identity.nickname, socketId: socket.id, connected: true, mediaState: { microphone: false, camera: false }, pingMs: null, buffering: false }
        room.participants.set(participant.id, participant)
      }
      socket.join(room.id)
      socket.data.roomId = room.id
      socket.data.participantId = participant.id
      ack?.(success({ room: snapshot(room) }))
      emitNotice(room, reconnecting ? 'reconnected' : 'joined', participant.nickname)
      emitState(room)
    })

    socket.on('room:leave', (input: unknown, ack?: Ack<{ left: true }>) => {
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.participantId !== 'string' || !UUID_PATTERN.test(input.participantId)) {
        return ack?.(failure('room-invalid', 'Room details are missing.'))
      }
      const room = roomsById.get(input.roomId)
      const participant = room?.participants.get(input.participantId)
      if (!room || !participant || participant.socketId !== socket.id) {
        socket.data.roomId = undefined
        socket.data.participantId = undefined
        return ack?.(success({ left: true }))
      }
      removeParticipant(room, participant)
      void socket.leave(room.id)
      socket.data.roomId = undefined
      socket.data.participantId = undefined
      ack?.(success({ left: true }))
    })

    socket.on('room:close', (input: unknown, ack?: Ack<{ closed: true }>) => {
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.participantId !== 'string' || !UUID_PATTERN.test(input.participantId) || typeof input.hostToken !== 'string' || input.hostToken.length < 32 || input.hostToken.length > 128) {
        return ack?.(failure('not-host', 'Only the room creator can close this room.'))
      }
      const room = roomsById.get(input.roomId)
      if (!room) return ack?.(getHistoryError(input.roomId) ?? failure('room-invalid', 'This room is no longer available.'))
      if (input.participantId !== room.hostParticipantId || !tokenMatches(room, input.hostToken)) {
        return ack?.(failure('not-host', 'Only the room creator can close this room.'))
      }
      io.to(room.id).emit('room:closed', { code: room.code, reason: 'closed' as const })
      removeRoom(room, 'closed')
      ack?.(success({ closed: true }))
    })

    socket.on('chat:send', (input: unknown, ack?: Ack<{ message: ChatMessage }>) => {
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.text !== 'string') {
        return ack?.(failure('invalid-chat-message', 'Enter a message with up to 500 characters.'))
      }
      const room = roomsById.get(input.roomId)
      const participantId = typeof socket.data.participantId === 'string' ? socket.data.participantId : ''
      const participant = room?.participants.get(participantId)
      if (!room || socket.data.roomId !== room.id || !participant?.connected || participant.socketId !== socket.id) {
        return ack?.(failure('not-room-member', 'Join this room before sending a message.'))
      }
      const text = input.text.trim()
      if (!text || Array.from(text).length > 500) {
        return ack?.(failure('invalid-chat-message', 'Messages must contain 1 to 500 characters.'))
      }
      const rateKey = `${room.id}:${participant.id}`
      const now = Date.now()
      const recent = (chatAttempts.get(rateKey) ?? []).filter((createdAt) => now - createdAt < chatRateLimitWindowMs)
      if (recent.length >= chatRateLimitMax) {
        chatAttempts.set(rateKey, recent)
        return ack?.(failure('chat-rate-limited', 'You are sending messages too quickly. Please wait a moment.'))
      }
      recent.push(now)
      chatAttempts.set(rateKey, recent)
      const message: ChatMessage = { id: randomUUID(), senderId: participant.id, senderNickname: participant.nickname, text, createdAt: now }
      const typingKey = `${room.id}:${participant.id}`
      const typingTimer = typingTimers.get(typingKey)
      if (typingTimer) clearTimeout(typingTimer)
      typingTimers.delete(typingKey)
      socket.to(room.id).emit('chat:typing', { participantId: participant.id, nickname: participant.nickname, isTyping: false })
      room.messages.push(message)
      if (room.messages.length > 100) room.messages.splice(0, room.messages.length - 100)
      io.to(room.id).emit('chat:message', message)
      ack?.(success({ message }))
    })

    socket.on('chat:typing', (input: unknown) => {
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.isTyping !== 'boolean') return
      const room = roomsById.get(input.roomId)
      const participantId = typeof socket.data.participantId === 'string' ? socket.data.participantId : ''
      const participant = room?.participants.get(participantId)
      if (!room || socket.data.roomId !== room.id || !participant?.connected || participant.socketId !== socket.id) return
      const key = `${room.id}:${participant.id}`
      const now = Date.now()
      const lastTypedAt = typingRate.get(key)
      if (lastTypedAt !== undefined && now - lastTypedAt < (input.isTyping ? 200 : 80)) return
      typingRate.set(key, now)
      if (input.isTyping) {
        const oldTimer = typingTimers.get(key)
        if (oldTimer) clearTimeout(oldTimer)
        socket.to(room.id).emit('chat:typing', { participantId: participant.id, nickname: participant.nickname, isTyping: true })
        const timer = setTimeout(() => {
          typingTimers.delete(key)
          io.to(room.id).emit('chat:typing', { participantId: participant.id, nickname: participant.nickname, isTyping: false })
        }, 3_000)
        timer.unref()
        typingTimers.set(key, timer)
      } else {
        const timer = typingTimers.get(key)
        if (timer) clearTimeout(timer)
        typingTimers.delete(key)
        socket.to(room.id).emit('chat:typing', { participantId: participant.id, nickname: participant.nickname, isTyping: false })
      }
    })

    socket.on('ping:measure', (input: unknown, ack?: (result: { ok: boolean; serverTime: number }) => void) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.({ ok: false, serverTime: Date.now() })
      const room = roomResult.data
      const key = `${room.id}:${socket.data.participantId as string}`
      const now = Date.now()
      if (now - (pingMeasureAttempts.get(key) ?? 0) < 2_000) return ack?.({ ok: false, serverTime: now })
      pingMeasureAttempts.set(key, now)
      ack?.({ ok: true, serverTime: Date.now() })
    })

    socket.on('playback:buffering', (input: unknown) => {
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.buffering !== 'boolean') return
      const room = roomsById.get(input.roomId)
      const participantId = typeof socket.data.participantId === 'string' ? socket.data.participantId : ''
      const participant = room?.participants.get(participantId)
      if (!room || socket.data.roomId !== room.id || !participant?.connected || participant.socketId !== socket.id) return
      const key = `${room.id}:${participant.id}`
      const now = Date.now()
      if (participant.buffering === input.buffering || (input.buffering && now - (bufferingAttempts.get(key) ?? 0) < 400)) return
      bufferingAttempts.set(key, now)
      participant.buffering = input.buffering
      emitState(room)
    })

    socket.on('ping:report', (input: unknown) => {
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.pingMs !== 'number' || !Number.isFinite(input.pingMs) || input.pingMs < 0 || input.pingMs > 60_000) return
      const room = roomsById.get(input.roomId)
      const participantId = typeof socket.data.participantId === 'string' ? socket.data.participantId : ''
      const participant = room?.participants.get(participantId)
      if (!room || socket.data.roomId !== room.id || !participant?.connected || participant.socketId !== socket.id) return
      const key = `${room.id}:${participant.id}`
      const now = Date.now()
      if (now - (pingAttempts.get(key) ?? 0) < 2_000) return
      pingAttempts.set(key, now)
      participant.pingMs = Math.round(input.pingMs)
      emitState(room)
    })

    socket.on('room:remove-participant', (input: unknown, ack?: Ack<{ removed: true }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.hostToken !== 'string' || input.hostToken.length < 32 || input.hostToken.length > 128 || typeof input.targetParticipantId !== 'string' || !UUID_PATTERN.test(input.targetParticipantId)) return ack?.(failure('not-host', 'Only the room creator can remove participants.'))
      const room = roomResult.data
      const actorId = socket.data.participantId as string
      if (actorId !== room.hostParticipantId || !tokenMatches(room, input.hostToken)) return ack?.(failure('not-host', 'Only the room creator can remove participants.'))
      const targetId = input.targetParticipantId.toLowerCase()
      const target = room.participants.get(targetId)
      if (!target || targetId === room.hostParticipantId || targetId === actorId) return ack?.(failure('not-room-member', 'That participant is not in this room.'))
      room.removedIds.add(targetId)
      if (target.socketId) {
        const targetSocket = io.sockets.sockets.get(target.socketId)
        targetSocket?.emit('room:removed', { code: room.code })
        if (targetSocket) {
          targetSocket.data.roomId = undefined
          targetSocket.data.participantId = undefined
          void targetSocket.leave(room.id)
          targetSocket.disconnect(true)
        }
      }
      removeParticipant(room, target)
      ack?.(success({ removed: true }))
    })

    socket.on('reaction:send', (input: unknown, ack?: Ack<{ accepted: true }>) => {
      const allowedReactions: readonly string[] = ['😱', '👻', '😨', '😂', '❤️', '😭', '😮', '👏', '🔥']
      if (!isRecord(input) || typeof input.roomId !== 'string' || !UUID_PATTERN.test(input.roomId) || typeof input.emoji !== 'string' || !allowedReactions.includes(input.emoji)) {
        return ack?.(failure('invalid-reaction', 'Choose one of the available room reactions.'))
      }
      const room = roomsById.get(input.roomId)
      const participantId = typeof socket.data.participantId === 'string' ? socket.data.participantId : ''
      const participant = room?.participants.get(participantId)
      if (!room || socket.data.roomId !== room.id || !participant?.connected || participant.socketId !== socket.id) {
        return ack?.(failure('not-room-member', 'Join this room before reacting.'))
      }
      const rateKey = `${room.id}:${participant.id}`
      const now = Date.now()
      const recent = (reactionAttempts.get(rateKey) ?? []).filter((createdAt) => now - createdAt < 5_000)
      if (recent.length >= 6) {
        reactionAttempts.set(rateKey, recent)
        return ack?.(failure('reaction-rate-limited', 'You are reacting too quickly. Please wait a moment.'))
      }
      recent.push(now)
      reactionAttempts.set(rateKey, recent)
      const reaction: ReactionEvent = { id: randomUUID(), roomId: room.id, senderId: participant.id, senderNickname: participant.nickname, emoji: input.emoji as ReactionEmoji, createdAt: now }
      io.to(room.id).emit('reaction:show', reaction)
      ack?.(success({ accepted: true }))
    })

    socket.on('queue:add', (input: unknown, ack?: Ack<{ item: QueueItem }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.url !== 'string' || input.url.length > 2_048) return ack?.(failure('invalid-video-url', 'Paste a supported YouTube video URL.'))
      const room = roomResult.data
      const participant = room.participants.get(socket.data.participantId as string)!
      const videoId = parseYouTubeVideoId(input.url)
      if (!videoId) return ack?.(failure('invalid-video-url', 'Use a YouTube watch, youtu.be, shorts, or embed video URL.'))
      if (room.queue.length >= 20) return ack?.(failure('queue-full', 'The queue is full. Remove a video before adding another.'))
      const key = `${room.id}:${participant.id}`
      const now = Date.now()
      const recent = (queueAttempts.get(key) ?? []).filter((at) => now - at < queueRateLimitWindowMs)
      if (recent.length >= queueRateLimitMax) return ack?.(failure('queue-rate-limited', 'You are changing the queue too quickly. Wait a moment.'))
      recent.push(now)
      queueAttempts.set(key, recent)
      const item: QueueItem = { id: randomUUID(), videoId, url: input.url.trim(), addedBy: participant.id, nickname: participant.nickname, createdAt: now }
      room.queue.push(item)
      emitState(room)
      ack?.(success({ item }))
    })

    socket.on('queue:remove', (input: unknown, ack?: Ack<{ removed: true }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.itemId !== 'string' || !UUID_PATTERN.test(input.itemId)) return ack?.(failure('invalid-playback-command', 'Choose a valid queue item.'))
      const room = roomResult.data
      const participantId = socket.data.participantId as string
      const key = `${room.id}:${participantId}`
      const now = Date.now()
      const recent = (queueAttempts.get(key) ?? []).filter((at) => now - at < queueRateLimitWindowMs)
      if (recent.length >= queueRateLimitMax) return ack?.(failure('queue-rate-limited', 'You are changing the queue too quickly. Wait a moment.'))
      recent.push(now)
      queueAttempts.set(key, recent)
      const before = room.queue.length
      room.queue = room.queue.filter((item) => item.id !== input.itemId)
      if (before === room.queue.length) return ack?.(failure('invalid-playback-command', 'That video is no longer in the queue.'))
      emitState(room)
      ack?.(success({ removed: true }))
    })

    socket.on('queue:ended', (input: unknown, ack?: Ack<{ playback: PlaybackState; advanced: boolean }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.videoId !== 'string' || !/^[\w-]{11}$/.test(input.videoId) || typeof input.version !== 'number' || !Number.isSafeInteger(input.version)) return ack?.(failure('invalid-playback-command', 'The completed video state was invalid.'))
      const room = roomResult.data
      if (room.playback.videoId !== input.videoId || room.playback.version !== input.version || !room.playback.playing) return ack?.(success({ playback: playbackSnapshot(room.playback), advanced: false }))
      const now = Date.now()
      const next = room.queue.shift()
      room.playback = next
        ? { videoId: next.videoId, playing: true, position: 0, updatedAt: now, serverNow: now, version: room.playback.version + 1 }
        : { ...playbackSnapshot(room.playback, now), playing: false, updatedAt: now, serverNow: now, version: room.playback.version + 1 }
      emitState(room)
      const playback = playbackSnapshot(room.playback, now)
      io.to(room.id).emit('playback:state', { roomId: room.id, playback })
      ack?.(success({ playback, advanced: Boolean(next) }))
    })

    socket.on('playback:load-video', (input: unknown, ack?: Ack<{ playback: PlaybackState }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.url !== 'string') return ack?.(failure('invalid-video-url', 'Paste a supported YouTube video URL.'))
      const videoId = parseYouTubeVideoId(input.url)
      if (!videoId) return ack?.(failure('invalid-video-url', 'Use a YouTube watch, youtu.be, shorts, or embed video URL.'))
      const room = roomResult.data
      room.playback = {
        videoId,
        playing: false,
        position: 0,
        updatedAt: Date.now(),
        serverNow: Date.now(),
        version: room.playback.version + 1,
      }
      const playback = playbackSnapshot(room.playback)
      socket.to(room.id).emit('playback:state', { roomId: room.id, playback })
      ack?.(success({ playback }))
    })

    socket.on('room:open-youtube', (input: unknown, ack?: Ack<{ activePanel: 'youtube' }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      const room = roomResult.data
      room.activePanel = 'youtube'
      io.to(room.id).emit('room:state', snapshot(room))
      ack?.(success({ activePanel: 'youtube' }))
    })

    socket.on('screen-share:start', (input: unknown, ack?: Ack<{ sharing: ScreenShareState }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      const room = roomResult.data
      const participantId = socket.data.participantId as string
      if (room.screenShare && room.screenShare.sharerId !== participantId) {
        return ack?.(failure('screen-share-active', 'Someone is already sharing their screen.'))
      }
      if (room.screenShare) return ack?.(success({ sharing: room.screenShare }))

      const now = Date.now()
      room.screenShare = { sharerId: participantId, startedAt: now }
      if (room.playback.videoId && room.playback.playing) {
        const current = playbackSnapshot(room.playback, now)
        room.playback = { ...current, playing: false, updatedAt: now, serverNow: now, version: current.version + 1 }
        io.to(room.id).emit('playback:state', { roomId: room.id, playback: playbackSnapshot(room.playback, now) })
      }
      emitState(room)
      ack?.(success({ sharing: room.screenShare }))
    })

    socket.on('screen-share:stop', (input: unknown, ack?: Ack<{ stopped: boolean }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      const room = roomResult.data
      if (!room.screenShare) return ack?.(success({ stopped: false }))
      room.screenShare = null
      emitState(room)
      ack?.(success({ stopped: true }))
    })

    socket.on('screen-share:ice-config', (input: unknown, ack?: Ack<{ iceServers: IceServerConfig[] }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      ack?.(success({ iceServers: getIceServers() }))
    })

    socket.on('call:ice-config', (input: unknown, ack?: Ack<{ iceServers: IceServerConfig[] }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      ack?.(success({ iceServers: getIceServers() }))
    })

    socket.on('call:media-state', (input: unknown, ack?: Ack<{ mediaState: ParticipantMediaState }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.microphone !== 'boolean' || typeof input.camera !== 'boolean') {
        return ack?.(failure('invalid-media-state', 'Microphone and camera state must be true or false.'))
      }
      const room = roomResult.data
      const participant = room.participants.get(socket.data.participantId as string)
      if (!participant) return ack?.(failure('not-room-member', 'Join this room before changing call media.'))
      participant.mediaState = { microphone: input.microphone, camera: input.camera }
      emitState(room)
      ack?.(success({ mediaState: { ...participant.mediaState } }))
    })

    socket.on('call:signal', (input: unknown, ack?: Ack<{ sent: true }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.targetParticipantId !== 'string' || !UUID_PATTERN.test(input.targetParticipantId) || typeof input.signalId !== 'string' || !UUID_PATTERN.test(input.signalId) || !isRtcSignal(input.signal)) {
        return ack?.(failure('invalid-call-signal', 'The call connection signal was invalid.'))
      }
      const room = roomResult.data
      const fromParticipantId = socket.data.participantId as string
      const targetParticipantId = input.targetParticipantId.toLowerCase()
      if (targetParticipantId === fromParticipantId) return ack?.(failure('invalid-call-signal', 'Call signals must target another room member.'))
      const target = room.participants.get(targetParticipantId)
      if (!target?.connected || !target.socketId) return ack?.(failure('not-room-member', 'The other participant is not connected to this room.'))
      io.to(target.socketId).emit('call:signal', {
        roomId: room.id,
        signalId: input.signalId,
        fromParticipantId,
        signal: input.signal,
      } satisfies CallSignalMessage)
      ack?.(success({ sent: true }))
    })

    socket.on('screen-share:signal', (input: unknown, ack?: Ack<{ sent: true }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || typeof input.targetParticipantId !== 'string' || !UUID_PATTERN.test(input.targetParticipantId) || typeof input.signalId !== 'string' || !UUID_PATTERN.test(input.signalId) || !isRtcSignal(input.signal)) {
        return ack?.(failure('invalid-screen-share-signal', 'The WebRTC signal was invalid.'))
      }
      const room = roomResult.data
      if (!room.screenShare) return ack?.(failure('screen-share-inactive', 'Screen sharing is not active.'))
      const fromParticipantId = socket.data.participantId as string
      const targetParticipantId = input.targetParticipantId.toLowerCase()
      if (targetParticipantId === fromParticipantId || (fromParticipantId !== room.screenShare.sharerId && targetParticipantId !== room.screenShare.sharerId)) {
        return ack?.(failure('invalid-screen-share-signal', 'Signals can only be sent between the sharer and another room member.'))
      }
      const target = room.participants.get(targetParticipantId)
      if (!target?.connected || !target.socketId) return ack?.(failure('not-room-member', 'The other participant is not connected.'))
      io.to(target.socketId).emit('screen-share:signal', {
        roomId: room.id,
        signalId: input.signalId,
        fromParticipantId,
        signal: input.signal,
      })
      ack?.(success({ sent: true }))
    })

    socket.on('playback:command', (input: unknown, ack?: Ack<{ playback: PlaybackState }>) => {
      const roomResult = findPlaybackRoom(socket, input)
      if (!roomResult.ok) return ack?.(roomResult)
      if (!isRecord(input) || !['play', 'pause', 'seek'].includes(String(input.action))) {
        return ack?.(failure('invalid-playback-command', 'Use a play, pause, or seek command.'))
      }
      const room = roomResult.data
      if (!room.playback.videoId) return ack?.(failure('invalid-playback-command', 'Choose a YouTube video before controlling playback.'))
      const action = input.action as 'play' | 'pause' | 'seek'
      if (input.position !== undefined && (typeof input.position !== 'number' || !Number.isFinite(input.position) || input.position < 0 || input.position > 1_000_000)) {
        return ack?.(failure('invalid-playback-command', 'Playback position must be a valid non-negative number.'))
      }
      if (action === 'seek' && typeof input.position !== 'number') {
        return ack?.(failure('invalid-playback-command', 'A seek command needs a playback position.'))
      }
      const updatedAt = Date.now()
      const current = playbackSnapshot(room.playback, updatedAt)
      room.playback = {
        videoId: current.videoId,
        playing: action === 'play' ? true : action === 'pause' ? false : current.playing,
        position: typeof input.position === 'number' ? input.position : current.position,
        updatedAt,
        serverNow: updatedAt,
        version: room.playback.version + 1,
      }
      const playback = playbackSnapshot(room.playback)
      socket.to(room.id).emit('playback:state', { roomId: room.id, playback })
      ack?.(success({ playback }))
    })

    socket.on('disconnect', () => {
      joinAttempts.delete(socket.id)
      const roomId = socket.data.roomId as string | undefined
      const participantId = socket.data.participantId as string | undefined
      if (!roomId || !participantId) return
      const room = roomsById.get(roomId)
      const participant = room?.participants.get(participantId)
      if (!room || !participant || participant.socketId !== socket.id) return
      if (room.screenShare?.sharerId === participant.id) room.screenShare = null
      participant.connected = false
      participant.socketId = null
      participant.mediaState = { microphone: false, camera: false }
      participant.pingMs = null
      participant.buffering = false
      const typingKey = `${room.id}:${participant.id}`
      const typingTimer = typingTimers.get(typingKey)
      if (typingTimer) clearTimeout(typingTimer)
      typingTimers.delete(typingKey)
      socket.to(room.id).emit('chat:typing', { participantId: participant.id, nickname: participant.nickname, isTyping: false })
      participant.disconnectTimer = setTimeout(() => {
        if (roomsById.get(room.id) === room && room.participants.get(participant.id) === participant && !participant.connected) {
          removeParticipant(room, participant)
        }
      }, reconnectGraceMs)
      participant.disconnectTimer.unref()
      emitState(room)
    })
  })

  return { app, httpServer, io }
}
