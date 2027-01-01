import { useCallback, useEffect, useRef, useState } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { CallSignalMessage, ChatMessage, ParticipantMediaState, PlaybackState, ReactionEmoji, ReactionEvent, RoomCapacity, RoomNotice, RoomResult, RoomSnapshot, ScreenShareSignalMessage, ScreenShareState } from '../types/rooms'
import { clearRoomCodeFromUrl } from '../utils/roomLinks'

const SERVER_URL = import.meta.env.VITE_SERVER_URL?.trim() || (import.meta.env.DEV ? 'http://localhost:3001' : '')
const HOST_TOKEN_PREFIX = 'telecast.hostToken.'
const ACK_TIMEOUT_MS = 8_000
const SERVER_WAKE_TIMEOUT_MS = 65_000
const SERVER_STARTING_MESSAGE = 'Starting server, this can take about a minute.'

type ConnectionState = 'offline' | 'connected' | 'reconnecting'
type Identity = { nickname: string; participantId: string }
type CreateRoomData = { room: RoomSnapshot; hostToken: string }
type JoinRoomData = { room: RoomSnapshot }
type PlaybackData = { playback: PlaybackState }
type PlaybackAction = 'play' | 'pause' | 'seek'
type PlaybackActionResult = { ok: true } | { ok: false; message: string }
type ScreenShareActionResult = { ok: true; sharing: ScreenShareState } | { ok: false; message: string }
type IceServerConfig = { urls: string[]; username?: string; credential?: string }

function mergeMessages(...lists: ChatMessage[][]): ChatMessage[] {
  const unique = new Map<string, ChatMessage>()
  for (const list of lists) for (const message of list) unique.set(message.id, message)
  return [...unique.values()].sort((left, right) => left.createdAt - right.createdAt).slice(-100)
}

function isRoomResult<T>(value: unknown): value is RoomResult<T> {
  if (typeof value !== 'object' || value === null || !('ok' in value)) return false
  if (value.ok === true) return 'data' in value
  return value.ok === false && 'error' in value
}

function hostTokenKey(roomCode: string) {
  return `${HOST_TOKEN_PREFIX}${roomCode}`
}

function forgetRoomCodeInUrl() {
  const url = new URL(window.location.href)
  window.history.replaceState({}, '', clearRoomCodeFromUrl(url))
}

export function useRoomSession(nickname: string | null, participantId: string) {
  const [room, setRoom] = useState<RoomSnapshot | null>(null)
  const [notices, setNotices] = useState<RoomNotice[]>([])
  const [error, setError] = useState('')
  const [unavailable, setUnavailable] = useState<{ code: string; message: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [connectionState, setConnectionState] = useState<ConnectionState>('offline')
  const [myPingMs, setMyPingMs] = useState<number | null>(null)
  const pingAverageRef = useRef<number | null>(null)
  const [typingNickname, setTypingNickname] = useState<string | null>(null)
  const [screenSignals, setScreenSignals] = useState<ScreenShareSignalMessage[]>([])
  const [callSignals, setCallSignals] = useState<CallSignalMessage[]>([])
  const [reactions, setReactions] = useState<ReactionEvent[]>([])
  const reactionTimersRef = useRef(new Map<string, number>())
  const socketRef = useRef<Socket | null>(null)
  const mountedRef = useRef(false)
  const roomRef = useRef<RoomSnapshot | null>(null)
  const activeCodeRef = useRef<string | null>(null)
  const identityRef = useRef<Identity | null>(null)
  const hostTokenRef = useRef<string | null>(null)
  identityRef.current = nickname ? { nickname, participantId } : null

  const updateRoom = useCallback((nextRoom: RoomSnapshot | null) => {
    const currentRoom = roomRef.current
    const mergedRoom = nextRoom && currentRoom?.id === nextRoom.id
      ? {
          ...nextRoom,
          playback: currentRoom.playback.version > nextRoom.playback.version ? currentRoom.playback : nextRoom.playback,
          messages: mergeMessages(currentRoom.messages, nextRoom.messages),
        }
      : nextRoom
    roomRef.current = mergedRoom
    setRoom(mergedRoom)
  }, [])

  const updatePlayback = useCallback((roomId: string, playback: PlaybackState) => {
    const currentRoom = roomRef.current
    if (!currentRoom || currentRoom.id !== roomId || playback.version < currentRoom.playback.version) return
    updateRoom({ ...currentRoom, playback })
  }, [updateRoom])

  const receiveReaction = useCallback((reaction: ReactionEvent) => {
    const currentRoom = roomRef.current
    if (!currentRoom || currentRoom.id !== reaction.roomId || !currentRoom.participants.some((participant) => participant.id === reaction.senderId)) return
    const previous = reactionTimersRef.current
    setReactions((current) => {
      if (current.some((item) => item.id === reaction.id)) return current
      const next = [...current, reaction]
      for (const removed of next.slice(0, Math.max(0, next.length - 8))) {
        const timer = previous.get(removed.id)
        if (timer !== undefined) window.clearTimeout(timer)
        previous.delete(removed.id)
      }
      return next.slice(-8)
    })
    const timer = window.setTimeout(() => {
      reactionTimersRef.current.delete(reaction.id)
      setReactions((current) => current.filter((item) => item.id !== reaction.id))
    }, 3_000)
    previous.set(reaction.id, timer)
  }, [])

  const clearReactions = useCallback(() => {
    for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer)
    reactionTimersRef.current.clear()
    setReactions([])
  }, [])

  const emitRequest = useCallback(async <T,>(socket: Socket, event: string, payload: unknown): Promise<RoomResult<T>> => {
    if (!socket.connected) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => {
          socket.off('connect', onConnect)
          reject(new Error('The room server did not start within about a minute. Please try again.'))
        }, SERVER_WAKE_TIMEOUT_MS)
        const onConnect = () => {
          window.clearTimeout(timer)
          resolve()
        }
        socket.once('connect', onConnect)
        socket.connect()
      })
      setError((current) => current === SERVER_STARTING_MESSAGE ? '' : current)
    }
    const response: unknown = await socket.timeout(ACK_TIMEOUT_MS).emitWithAck(event, payload)
    if (!isRoomResult<T>(response)) throw new Error('The room server returned an invalid response.')
    return response
  }, [])

  const rejoinActiveRoom = useCallback(async (socket: Socket) => {
    const roomCode = activeCodeRef.current
    const identity = identityRef.current
    if (!roomCode || !identity || !socket.connected) return
    try {
      const result = await emitRequest<JoinRoomData>(socket, 'room:join', { ...identity, roomCode })
      if (!result.ok) {
        activeCodeRef.current = null
        hostTokenRef.current = null
        updateRoom(null)
        setError(result.error.message)
        if (['room-invalid', 'room-expired', 'room-closed', 'invalid-room-code'].includes(result.error.code)) setUnavailable({ code: result.error.code, message: result.error.message })
        forgetRoomCodeInUrl()
        return
      }
      updateRoom(result.data.room)
    } catch {
      setError('The connection dropped. Reconnecting to your room…')
    }
  }, [emitRequest, updateRoom])

  const getSocket = useCallback(() => {
    if (socketRef.current) return socketRef.current
    if (!SERVER_URL) throw new Error('Set VITE_SERVER_URL to the deployed TeleCast server URL.')
    const socket = io(SERVER_URL, { autoConnect: false, reconnection: true, reconnectionAttempts: Infinity, reconnectionDelay: 1_000, reconnectionDelayMax: 5_000, timeout: ACK_TIMEOUT_MS })
    socket.on('connect', () => {
      setConnectionState('connected')
      if (activeCodeRef.current) void rejoinActiveRoom(socket)
    })
    socket.on('disconnect', () => {
      setConnectionState(activeCodeRef.current ? 'reconnecting' : 'offline')
    })
    socket.on('connect_error', () => {
      setConnectionState('reconnecting')
      setError(SERVER_STARTING_MESSAGE)
    })
    socket.on('room:state', (nextRoom: RoomSnapshot) => {
      if (nextRoom.code === activeCodeRef.current) updateRoom(nextRoom)
    })
    socket.on('playback:state', (message: { roomId: string; playback: PlaybackState }) => {
      if (message.roomId === roomRef.current?.id) updatePlayback(message.roomId, message.playback)
    })
    socket.on('screen-share:signal', (message: ScreenShareSignalMessage) => {
      if (message.roomId !== roomRef.current?.id) return
      setScreenSignals((current) => [...current.slice(-199), message])
    })
    socket.on('call:signal', (message: CallSignalMessage) => {
      if (message.roomId !== roomRef.current?.id) return
      setCallSignals((current) => [...current.slice(-199), message])
    })
    socket.on('chat:message', (message: ChatMessage) => {
      const currentRoom = roomRef.current
      if (!currentRoom || !currentRoom.participants.some((participant) => participant.id === message.senderId)) return
      updateRoom({ ...currentRoom, messages: mergeMessages(currentRoom.messages, [message]) })
      if (message.senderId !== participantId) setTypingNickname(null)
    })
    socket.on('chat:typing', (message: { participantId: string; nickname: string; isTyping: boolean }) => {
      if (message.participantId === participantId) return
      setTypingNickname(message.isTyping ? message.nickname : null)
    })
    socket.on('room:removed', (message: { code: string }) => {
      if (message.code !== activeCodeRef.current) return
      activeCodeRef.current = null
      hostTokenRef.current = null
      updateRoom(null)
      setError('The host removed you from this room. You cannot rejoin with this participant ID.')
      forgetRoomCodeInUrl()
    })
    socket.on('reaction:show', receiveReaction)
    socket.on('room:notice', (notice: RoomNotice) => {
      setNotices((current) => [...current.slice(-49), notice])
    })
    socket.on('room:closed', (message: { code: string; reason: 'closed' | 'expired' }) => {
      if (message.code !== activeCodeRef.current) return
      activeCodeRef.current = null
      hostTokenRef.current = null
      try { window.sessionStorage.removeItem(hostTokenKey(message.code)) } catch { /* storage is optional */ }
      updateRoom(null)
      const messageText = message.reason === 'closed' ? 'The host closed this room.' : 'This room expired after it was empty.'
      setError(messageText)
      setUnavailable({ code: message.reason === 'closed' ? 'room-closed' : 'room-expired', message: messageText })
      forgetRoomCodeInUrl()
    })
    socket.on('room:session-replaced', (message: { code: string }) => {
      if (message.code !== activeCodeRef.current) return
      activeCodeRef.current = null
      updateRoom(null)
      setError('This room session was reopened in another tab.')
      forgetRoomCodeInUrl()
    })
    socketRef.current = socket
    return socket
  }, [participantId, receiveReaction, rejoinActiveRoom, updatePlayback, updateRoom])

  useEffect(() => {
    if (!room || connectionState !== 'connected') { setMyPingMs(null); pingAverageRef.current = null; return }
    let active = true
    const runPing = async () => {
      const socket = getSocket()
      if (!socket.connected) return
      const started = performance.now()
      try {
        const result = await socket.timeout(4_000).emitWithAck('ping:measure', { roomId: room.id, participantId }) as { ok?: boolean }
        if (!active || result.ok !== true) return
        const sample = Math.max(0, Math.round(performance.now() - started))
        const average = pingAverageRef.current === null ? sample : pingAverageRef.current * 0.7 + sample * 0.3
        pingAverageRef.current = average
        const smooth = Math.round(average)
        setMyPingMs(smooth)
        socket.emit('ping:report', { roomId: room.id, pingMs: smooth })
      } catch { if (active) setMyPingMs(null) }
    }
    void runPing()
    const timer = window.setInterval(() => void runPing(), 4_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [room?.id, connectionState, getSocket, participantId])

  const createRoom = useCallback(async (capacity: RoomCapacity) => {
    const identity = identityRef.current
    if (!identity) {
      setError('Enter a nickname before creating a room.')
      return false
    }
    setBusy(true)
    setError('')
    setUnavailable(null)
    try {
      const result = await emitRequest<CreateRoomData>(getSocket(), 'room:create', { ...identity, capacity })
      if (!result.ok) {
        setError(result.error.message)
        return false
      }
      activeCodeRef.current = result.data.room.code
      hostTokenRef.current = result.data.hostToken
      try { window.sessionStorage.setItem(hostTokenKey(result.data.room.code), result.data.hostToken) } catch { /* server still verifies the token */ }
      setNotices([])
      setScreenSignals([])
      setCallSignals([])
      clearReactions()
      updateRoom(result.data.room)
      return true
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not create the room. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }, [clearReactions, emitRequest, getSocket, updateRoom])

  const joinRoom = useCallback(async (rawCode: string) => {
    const identity = identityRef.current
    const roomCode = rawCode.trim().toUpperCase()
    if (!identity) {
      setError('Enter a nickname before joining a room.')
      return false
    }
    setBusy(true)
    setError('')
    setUnavailable(null)
    try {
      const result = await emitRequest<JoinRoomData>(getSocket(), 'room:join', { ...identity, roomCode })
      if (!result.ok) {
        setError(result.error.message)
        if (['room-invalid', 'room-expired', 'room-closed', 'invalid-room-code'].includes(result.error.code)) setUnavailable({ code: result.error.code, message: result.error.message })
        return false
      }
      activeCodeRef.current = result.data.room.code
      hostTokenRef.current = null
      try { hostTokenRef.current = window.sessionStorage.getItem(hostTokenKey(result.data.room.code)) } catch { /* storage is optional */ }
      setNotices([])
      setScreenSignals([])
      setCallSignals([])
      clearReactions()
      updateRoom(result.data.room)
      return true
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not join the room. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }, [clearReactions, emitRequest, getSocket, updateRoom])

  const leaveRoom = useCallback(async () => {
    const currentRoom = roomRef.current
    const socket = socketRef.current
    const currentIdentity = identityRef.current
    activeCodeRef.current = null
    if (currentRoom && socket?.connected && currentIdentity) {
      try {
        await emitRequest<{ left: true }>(socket, 'room:leave', { roomId: currentRoom.id, participantId: currentIdentity.participantId })
      } catch { /* the server clears disconnected participants after the reconnect grace period */ }
    }
    // Keep the creator's session-only token so they can rejoin and close the room later.
    hostTokenRef.current = null
    updateRoom(null)
    setNotices([])
    setScreenSignals([])
    setCallSignals([])
    clearReactions()
    setError('')
    setUnavailable(null)
    forgetRoomCodeInUrl()
  }, [clearReactions, emitRequest, updateRoom])

  const closeRoom = useCallback(async () => {
    const currentRoom = roomRef.current
    const currentIdentity = identityRef.current
    const socket = socketRef.current
    if (!currentRoom || !currentIdentity || !socket) return false
    let token = hostTokenRef.current
    if (!token) {
      try { token = window.sessionStorage.getItem(hostTokenKey(currentRoom.code)) } catch { token = null }
    }
    if (!token) {
      setError('The host secret is unavailable in this tab. Reopen the room from its invite link or leave it to expire.')
      return false
    }
    setBusy(true)
    setError('')
    try {
      const result = await emitRequest<{ closed: true }>(socket, 'room:close', {
        roomId: currentRoom.id,
        participantId: currentIdentity.participantId,
        hostToken: token,
      })
      if (!result.ok) {
        setError(result.error.message)
        return false
      }
      activeCodeRef.current = null
      hostTokenRef.current = null
      try { window.sessionStorage.removeItem(hostTokenKey(currentRoom.code)) } catch { /* storage is optional */ }
      updateRoom(null)
      setNotices([])
      setScreenSignals([])
      setCallSignals([])
      clearReactions()
      forgetRoomCodeInUrl()
      return true
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not close the room. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }, [clearReactions, emitRequest, updateRoom])

  const loadVideo = useCallback(async (url: string): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before loading a video.' }
    try {
      const result = await emitRequest<PlaybackData>(getSocket(), 'playback:load-video', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
        url,
      })
      if (!result.ok) return { ok: false, message: result.error.message }
      updatePlayback(currentRoom.id, result.data.playback)
      return { ok: true }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not load this video.' }
    }
  }, [emitRequest, getSocket, updatePlayback])

  const openYouTube = useCallback(async (): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before opening YouTube.' }
    try {
      const result = await emitRequest<{ activePanel: 'youtube' }>(getSocket(), 'room:open-youtube', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
      })
      if (!result.ok) return { ok: false, message: result.error.message }
      const latestRoom = roomRef.current
      if (latestRoom?.id === currentRoom.id) updateRoom({ ...latestRoom, activePanel: result.data.activePanel })
      return { ok: true }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not open YouTube for the room.' }
    }
  }, [emitRequest, getSocket, updateRoom])

  const sendPlaybackCommand = useCallback(async (action: PlaybackAction, position?: number): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before controlling playback.' }
    try {
      const result = await emitRequest<PlaybackData>(getSocket(), 'playback:command', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
        action,
        ...(position === undefined ? {} : { position }),
      })
      if (!result.ok) return { ok: false, message: result.error.message }
      updatePlayback(currentRoom.id, result.data.playback)
      return { ok: true }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not sync playback.' }
    }
  }, [emitRequest, getSocket, updatePlayback])

  const sendChatMessage = useCallback(async (text: string): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    if (!currentRoom || !identityRef.current) return { ok: false, message: 'Join a room before sending a message.' }
    try {
      const result = await emitRequest<{ message: ChatMessage }>(getSocket(), 'chat:send', { roomId: currentRoom.id, text })
      if (!result.ok) return { ok: false, message: result.error.message }
      const latestRoom = roomRef.current
      if (latestRoom?.id === currentRoom.id) {
        updateRoom({ ...latestRoom, messages: mergeMessages(latestRoom.messages, [result.data.message]) })
      }
      return { ok: true }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not send the message.' }
    }
  }, [emitRequest, getSocket, updateRoom])

  const sendChatTyping = useCallback((isTyping: boolean) => {
    const currentRoom = roomRef.current
    if (!currentRoom || !identityRef.current) return
    getSocket().emit('chat:typing', { roomId: currentRoom.id, isTyping })
  }, [getSocket])

  const sendPlaybackEnded = useCallback(async (videoId: string, version: number) => {
    const currentRoom = roomRef.current
    if (!currentRoom || !identityRef.current) return
    try {
      const result = await emitRequest<{ playback: PlaybackState; advanced: boolean }>(getSocket(), 'queue:ended', { roomId: currentRoom.id, participantId: identityRef.current.participantId, videoId, version })
      if (result.ok) updatePlayback(currentRoom.id, result.data.playback)
    } catch { /* another participant or reconnect can report the same end; server versioning makes it idempotent */ }
  }, [emitRequest, getSocket, updatePlayback])

  const sendPlaybackBuffering = useCallback((buffering: boolean) => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return
    getSocket().emit('playback:buffering', { roomId: currentRoom.id, participantId: identity.participantId, buffering })
  }, [getSocket])

  const addQueueItem = useCallback(async (url: string): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before editing the queue.' }
    try {
      const result = await emitRequest<{ item: RoomSnapshot['queue'][number] }>(getSocket(), 'queue:add', { roomId: currentRoom.id, participantId: identity.participantId, url })
      if (!result.ok) return { ok: false, message: result.error.message }
      const latest = roomRef.current
      if (latest?.id === currentRoom.id && !latest.queue.some((item) => item.id === result.data.item.id)) updateRoom({ ...latest, queue: [...latest.queue, result.data.item] })
      return { ok: true }
    } catch (requestError) { return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not add this video.' } }
  }, [emitRequest, getSocket, updateRoom])

  const removeQueueItem = useCallback(async (itemId: string): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before editing the queue.' }
    try {
      const result = await emitRequest<{ removed: true }>(getSocket(), 'queue:remove', { roomId: currentRoom.id, participantId: identity.participantId, itemId })
      if (!result.ok) return { ok: false, message: result.error.message }
      const latest = roomRef.current
      if (latest?.id === currentRoom.id) updateRoom({ ...latest, queue: latest.queue.filter((item) => item.id !== itemId) })
      return { ok: true }
    } catch (requestError) { return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not remove this video.' } }
  }, [emitRequest, getSocket, updateRoom])

  const removeParticipant = useCallback(async (targetParticipantId: string): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before managing participants.' }
    let hostToken = hostTokenRef.current
    if (!hostToken) { try { hostToken = window.sessionStorage.getItem(hostTokenKey(currentRoom.code)) } catch { hostToken = null } }
    if (!hostToken) return { ok: false, message: 'The host secret is unavailable in this tab.' }
    try {
      const result = await emitRequest<{ removed: true }>(getSocket(), 'room:remove-participant', { roomId: currentRoom.id, participantId: identity.participantId, hostToken, targetParticipantId })
      return result.ok ? { ok: true } : { ok: false, message: result.error.message }
    } catch (requestError) { return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not remove this participant.' } }
  }, [emitRequest, getSocket])

  const retryConnection = useCallback(() => {
    const socket = socketRef.current
    if (!socket) return
    setError('')
    if (socket.connected) {
      if (activeCodeRef.current) void rejoinActiveRoom(socket)
      return
    }
    socket.connect()
  }, [rejoinActiveRoom])

  const sendReaction = useCallback(async (emoji: ReactionEmoji): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    if (!currentRoom || !identityRef.current) return { ok: false, message: 'Join a room before reacting.' }
    try {
      const result = await emitRequest<{ accepted: true }>(getSocket(), 'reaction:send', { roomId: currentRoom.id, emoji })
      return result.ok ? { ok: true } : { ok: false, message: result.error.message }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not send this reaction.' }
    }
  }, [emitRequest, getSocket])

  const startScreenShare = useCallback(async (): Promise<ScreenShareActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before sharing your screen.' }
    try {
      const result = await emitRequest<{ sharing: ScreenShareState }>(getSocket(), 'screen-share:start', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
      })
      if (!result.ok) return { ok: false, message: result.error.message }
      const latestRoom = roomRef.current
      if (latestRoom?.id === currentRoom.id) updateRoom({ ...latestRoom, screenShare: result.data.sharing })
      return { ok: true, sharing: result.data.sharing }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not start screen sharing.' }
    }
  }, [emitRequest, getSocket, updateRoom])

  const stopScreenShare = useCallback(async (): Promise<PlaybackActionResult> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return { ok: false, message: 'Join a room before stopping screen sharing.' }
    try {
      const result = await emitRequest<{ stopped: boolean }>(getSocket(), 'screen-share:stop', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
      })
      if (!result.ok) return { ok: false, message: result.error.message }
      const latestRoom = roomRef.current
      if (latestRoom?.id === currentRoom.id) updateRoom({ ...latestRoom, screenShare: null })
      return { ok: true }
    } catch (requestError) {
      return { ok: false, message: requestError instanceof Error ? requestError.message : 'Could not stop screen sharing.' }
    }
  }, [emitRequest, getSocket, updateRoom])

  const getScreenShareIceServers = useCallback(async (): Promise<IceServerConfig[]> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) throw new Error('Join a room before opening a screen-share connection.')
    const result = await emitRequest<{ iceServers: IceServerConfig[] }>(getSocket(), 'screen-share:ice-config', {
      roomId: currentRoom.id,
      participantId: identity.participantId,
    })
    if (!result.ok) throw new Error(result.error.message)
    return result.data.iceServers
  }, [emitRequest, getSocket])

  const sendScreenShareSignal = useCallback(async (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit): Promise<boolean> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return false
    try {
      const result = await emitRequest<{ sent: true }>(getSocket(), 'screen-share:signal', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
        targetParticipantId,
        signalId: crypto.randomUUID(),
        signal,
      })
      return result.ok
    } catch {
      return false
    }
  }, [emitRequest, getSocket])

  const getCallIceServers = useCallback(async (): Promise<IceServerConfig[]> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) throw new Error('Join a room before opening a call connection.')
    const result = await emitRequest<{ iceServers: IceServerConfig[] }>(getSocket(), 'call:ice-config', {
      roomId: currentRoom.id,
      participantId: identity.participantId,
    })
    if (!result.ok) throw new Error(result.error.message)
    return result.data.iceServers
  }, [emitRequest, getSocket])

  const updateCallMediaState = useCallback(async (mediaState: ParticipantMediaState): Promise<boolean> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return false
    try {
      const result = await emitRequest<{ mediaState: ParticipantMediaState }>(getSocket(), 'call:media-state', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
        ...mediaState,
      })
      return result.ok
    } catch {
      return false
    }
  }, [emitRequest, getSocket])

  const sendCallSignal = useCallback(async (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit): Promise<boolean> => {
    const currentRoom = roomRef.current
    const identity = identityRef.current
    if (!currentRoom || !identity) return false
    try {
      const result = await emitRequest<{ sent: true }>(getSocket(), 'call:signal', {
        roomId: currentRoom.id,
        participantId: identity.participantId,
        targetParticipantId,
        signalId: crypto.randomUUID(),
        signal,
      })
      return result.ok
    } catch {
      return false
    }
  }, [emitRequest, getSocket])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      queueMicrotask(() => {
        if (mountedRef.current) return
        for (const timer of reactionTimersRef.current.values()) window.clearTimeout(timer)
        reactionTimersRef.current.clear()
        socketRef.current?.disconnect()
        socketRef.current = null
      })
    }
  }, [])

  return { room, notices, error, unavailable, busy, connectionState, myPingMs, typingNickname, screenSignals, callSignals, reactions, createRoom, joinRoom, leaveRoom, closeRoom, loadVideo, sendPlaybackCommand, sendPlaybackEnded, sendPlaybackBuffering, sendChatMessage, sendChatTyping, addQueueItem, removeQueueItem, removeParticipant, sendReaction, openYouTube, startScreenShare, stopScreenShare, getScreenShareIceServers, sendScreenShareSignal, getCallIceServers, updateCallMediaState, sendCallSignal, retryConnection, clearUnavailable: () => { setUnavailable(null); setError('') }, clearError: () => setError('') }
}
