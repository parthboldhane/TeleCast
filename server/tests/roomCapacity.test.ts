import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoomServer } from '../src/roomServer.js'
import type { ChatMessage, ReactionEvent, RoomResult, RoomSnapshot } from '../src/roomServer.js'

const ORIGIN = 'http://localhost:5173'
type Client = Socket
type TestServer = ReturnType<typeof createRoomServer> & { url: string }

function connect(url: string): Promise<Client> {
  const socket = io(url, { forceNew: true, reconnection: false, timeout: 2_000, transports: ['websocket'], extraHeaders: { Origin: ORIGIN } })
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
}

function request<T>(socket: Client, event: string, payload: unknown): Promise<RoomResult<T>> {
  return socket.timeout(2_000).emitWithAck(event, payload) as Promise<RoomResult<T>>
}

function waitForEvent<T>(socket: Client, event: string, predicate: (value: T) => boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, listener)
      reject(new Error(`Timed out waiting for ${event}`))
    }, 2_000)
    const listener = (value: T) => {
      if (!predicate(value)) return
      clearTimeout(timer)
      socket.off(event, listener)
      resolve(value)
    }
    socket.on(event, listener)
  })
}

function waitForRoom(socket: Client, predicate: (room: RoomSnapshot) => boolean): Promise<RoomSnapshot> {
  return waitForEvent(socket, 'room:state', predicate)
}

async function startServer(): Promise<TestServer> {
  const server = createRoomServer({ allowedOrigins: [ORIGIN] })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  return { ...server, url: `http://127.0.0.1:${address.port}` }
}

async function stopServer(server: TestServer, clients: Client[]) {
  clients.forEach((client) => client.disconnect())
  await new Promise<void>((resolve) => server.io.close(() => resolve()))
}

test('room creation defaults to 2, accepts 5, rejects other sizes, and ignores ROOM_CAPACITY', async () => {
  const previousCapacity = process.env.ROOM_CAPACITY
  process.env.ROOM_CAPACITY = '3'
  const server = await startServer()
  const clients: Client[] = []
  try {
    const defaultHost = await connect(server.url)
    clients.push(defaultHost)
    const defaultRoom = await request<{ room: RoomSnapshot }>(defaultHost, 'room:create', { participantId: randomUUID(), nickname: 'Default Host' })
    assert.equal(defaultRoom.ok, true)
    if (defaultRoom.ok) assert.equal(defaultRoom.data.room.capacity, 2)

    const selectedHost = await connect(server.url)
    clients.push(selectedHost)
    const invalidSizes: unknown[] = [0, 1, 3, 4, 6, '5', null]
    for (const capacity of invalidSizes) {
      const invalid = await request(selectedHost, 'room:create', { participantId: randomUUID(), nickname: 'Selected Host', capacity })
      assert.equal(invalid.ok, false)
      if (!invalid.ok) assert.equal(invalid.error.code, 'invalid-room-capacity')
    }
    const selectedRoom = await request<{ room: RoomSnapshot }>(selectedHost, 'room:create', { participantId: randomUUID(), nickname: 'Selected Host', capacity: 5 })
    assert.equal(selectedRoom.ok, true)
    if (selectedRoom.ok) assert.equal(selectedRoom.data.room.capacity, 5)
  } finally {
    await stopServer(server, clients)
    if (previousCapacity === undefined) delete process.env.ROOM_CAPACITY
    else process.env.ROOM_CAPACITY = previousCapacity
  }
})

test('a 2-person room rejects concurrent third joins and frees the seat on leave', async () => {
  const server = await startServer()
  const clients: Client[] = []
  try {
    const host = await connect(server.url)
    const first = await connect(server.url)
    const second = await connect(server.url)
    clients.push(host, first, second)
    const hostId = randomUUID()
    const firstId = randomUUID()
    const secondId = randomUUID()
    const created = await request<{ room: RoomSnapshot }>(host, 'room:create', { participantId: hostId, nickname: 'Host', capacity: 2 })
    assert.equal(created.ok, true)
    if (!created.ok) return

    const joins = await Promise.all([
      request<{ room: RoomSnapshot }>(first, 'room:join', { roomCode: created.data.room.code, participantId: firstId, nickname: 'First' }),
      request<{ room: RoomSnapshot }>(second, 'room:join', { roomCode: created.data.room.code, participantId: secondId, nickname: 'Second' }),
    ])
    const winnerIndex = joins.findIndex((result) => result.ok)
    const loserIndex = winnerIndex === 0 ? 1 : 0
    assert.notEqual(winnerIndex, -1)
    assert.equal(joins.filter((result) => result.ok).length, 1)
    const rejected = joins[loserIndex]
    assert.ok(rejected && !rejected.ok)
    if (rejected && !rejected.ok) {
      assert.equal(rejected.error.code, 'room-full')
      assert.equal(rejected.error.message, 'This room is full.')
    }

    const winner = winnerIndex === 0 ? first : second
    const loser = winnerIndex === 0 ? second : first
    const winnerId = winnerIndex === 0 ? firstId : secondId
    const loserId = winnerIndex === 0 ? secondId : firstId
    const left = await request<{ left: true }>(winner, 'room:leave', { roomId: created.data.room.id, participantId: winnerId })
    assert.equal(left.ok, true)
    const retryJoin = await request<{ room: RoomSnapshot }>(loser, 'room:join', { roomCode: created.data.room.code, participantId: loserId, nickname: 'Second chance' })
    assert.equal(retryJoin.ok, true)
    if (retryJoin.ok) assert.equal(retryJoin.data.room.participants.length, 2)
  } finally {
    await stopServer(server, clients)
  }
})

test('a 5-person room handles concurrent joins and all room features, media signaling, reconnects, and leave', async () => {
  const server = await startServer()
  const clients: Client[] = []
  try {
    const host = await connect(server.url)
    clients.push(host)
    const hostId = randomUUID()
    const created = await request<{ room: RoomSnapshot }>(host, 'room:create', { participantId: hostId, nickname: 'Host', capacity: 5 })
    assert.equal(created.ok, true)
    if (!created.ok) return

    const initialGuests: Array<{ socket: Client; id: string }> = []
    for (let index = 1; index <= 3; index += 1) {
      const socket = await connect(server.url)
      clients.push(socket)
      const id = randomUUID()
      const joined = await request<{ room: RoomSnapshot }>(socket, 'room:join', { roomCode: created.data.room.code, participantId: id, nickname: `Guest ${index}` })
      assert.equal(joined.ok, true)
      initialGuests.push({ socket, id })
    }

    const fifthCandidate = await connect(server.url)
    const sixthCandidate = await connect(server.url)
    clients.push(fifthCandidate, sixthCandidate)
    const fifthId = randomUUID()
    const sixthId = randomUUID()
    const racingJoins = await Promise.all([
      request<{ room: RoomSnapshot }>(fifthCandidate, 'room:join', { roomCode: created.data.room.code, participantId: fifthId, nickname: 'Guest 4' }),
      request<{ room: RoomSnapshot }>(sixthCandidate, 'room:join', { roomCode: created.data.room.code, participantId: sixthId, nickname: 'Guest 5' }),
    ])
    assert.equal(racingJoins.filter((result) => result.ok).length, 1)
    const winnerIndex = racingJoins.findIndex((result) => result.ok)
    const winningSocket = winnerIndex === 0 ? fifthCandidate : sixthCandidate
    const winningId = winnerIndex === 0 ? fifthId : sixthId
    const waitingSocket = winnerIndex === 0 ? sixthCandidate : fifthCandidate
    const waitingId = winnerIndex === 0 ? sixthId : fifthId
    const fullResult = racingJoins[1 - winnerIndex]
    assert.ok(fullResult && !fullResult.ok)
    if (fullResult && !fullResult.ok) {
      assert.equal(fullResult.error.code, 'room-full')
      assert.equal(fullResult.error.message, 'This room is full.')
    }

    const active = [
      { socket: host, id: hostId },
      ...initialGuests,
      { socket: winningSocket, id: winningId },
    ]
    assert.equal(active.length, 5)
    const videoId = 'M7lc1UVf-VE'
    const playbackWaits = active.slice(1).map(({ socket }) => waitForEvent<{ playback: RoomSnapshot['playback'] }>(socket, 'playback:state', (message) => message.playback.videoId === videoId))
    const playback = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:load-video', { roomId: created.data.room.id, participantId: hostId, url: `https://youtu.be/${videoId}` })
    assert.equal(playback.ok, true)
    await Promise.all(playbackWaits)

    const chatWaits = active.map(({ socket }) => waitForEvent<ChatMessage>(socket, 'chat:message', (message) => message.text === 'Everyone is here.'))
    const chat = await request<{ message: ChatMessage }>(host, 'chat:send', { roomId: created.data.room.id, text: 'Everyone is here.' })
    assert.equal(chat.ok, true)
    await Promise.all(chatWaits)

    const queueWaits = active.map(({ socket }) => waitForRoom(socket, (room) => room.queue.some((item) => item.videoId === videoId)))
    const queued = await request(host, 'queue:add', { roomId: created.data.room.id, participantId: hostId, url: `https://youtu.be/${videoId}` })
    assert.equal(queued.ok, true)
    await Promise.all(queueWaits)

    const reactionWaits = active.map(({ socket }) => waitForEvent<ReactionEvent>(socket, 'reaction:show', (reaction) => reaction.emoji === '👏' && reaction.senderId === hostId))
    const reaction = await request(host, 'reaction:send', { roomId: created.data.room.id, emoji: '👏' })
    assert.equal(reaction.ok, true)
    await Promise.all(reactionWaits)

    const micStateWaits = active.map(({ socket }) => waitForRoom(socket, (room) => room.participants.some((person) => person.id === hostId && person.mediaState.microphone)))
    const mediaState = await request(host, 'call:media-state', { roomId: created.data.room.id, participantId: hostId, microphone: true, camera: true })
    assert.equal(mediaState.ok, true)
    await Promise.all(micStateWaits)

    for (const { socket, id } of active.slice(1)) {
      const signalId = randomUUID()
      const signalWait = waitForEvent<{ signalId: string; fromParticipantId: string }>(socket, 'call:signal', (message) => message.signalId === signalId)
      const signal = await request(host, 'call:signal', { roomId: created.data.room.id, participantId: hostId, targetParticipantId: id, signalId, signal: { type: 'offer', sdp: 'v=0\r\n' } })
      assert.equal(signal.ok, true)
      assert.equal((await signalWait).fromParticipantId, hostId)
    }

    const shareWaits = active.map(({ socket }) => waitForRoom(socket, (room) => room.screenShare?.sharerId === hostId))
    const shareStarted = await request(host, 'screen-share:start', { roomId: created.data.room.id, participantId: hostId })
    assert.equal(shareStarted.ok, true)
    await Promise.all(shareWaits)
    for (const { socket, id } of active.slice(1)) {
      const signalId = randomUUID()
      const signalWait = waitForEvent<{ signalId: string; fromParticipantId: string }>(socket, 'screen-share:signal', (message) => message.signalId === signalId)
      const signal = await request(host, 'screen-share:signal', { roomId: created.data.room.id, participantId: hostId, targetParticipantId: id, signalId, signal: { type: 'offer', sdp: 'v=0\r\n' } })
      assert.equal(signal.ok, true)
      assert.equal((await signalWait).fromParticipantId, hostId)
    }

    const reconnecting = active[1]
    assert.ok(reconnecting)
    const offlineWaits = active.filter((person) => person.socket !== reconnecting.socket).map(({ socket }) => waitForRoom(socket, (room) => room.participants.some((person) => person.id === reconnecting.id && !person.connected)))
    reconnecting.socket.disconnect()
    await Promise.all(offlineWaits)
    const reconnectedSocket = await connect(server.url)
    clients.push(reconnectedSocket)
    const reconnectWaits = [host, ...active.slice(2).map((person) => person.socket)].map((socket) => waitForRoom(socket, (room) => room.participants.some((person) => person.id === reconnecting.id && person.connected)))
    const rejoined = await request<{ room: RoomSnapshot }>(reconnectedSocket, 'room:join', { roomCode: created.data.room.code, participantId: reconnecting.id, nickname: 'Reconnected guest' })
    assert.equal(rejoined.ok, true)
    if (rejoined.ok) assert.equal(rejoined.data.room.participants.length, 5)
    await Promise.all(reconnectWaits)

    const signalId = randomUUID()
    const reconnectSignalWait = waitForEvent<{ signalId: string }>(reconnectedSocket, 'call:signal', (message) => message.signalId === signalId)
    const reconnectSignal = await request(host, 'call:signal', { roomId: created.data.room.id, participantId: hostId, targetParticipantId: reconnecting.id, signalId, signal: { type: 'offer', sdp: 'v=0\r\n' } })
    assert.equal(reconnectSignal.ok, true)
    await reconnectSignalWait

    const leaving = active[2]
    assert.ok(leaving)
    const leaveWait = waitForRoom(host, (room) => room.participants.length === 4 && !room.participants.some((person) => person.id === leaving.id))
    const left = await request<{ left: true }>(leaving.socket, 'room:leave', { roomId: created.data.room.id, participantId: leaving.id })
    assert.equal(left.ok, true)
    await leaveWait
    const tookFreeSeat = await request<{ room: RoomSnapshot }>(waitingSocket, 'room:join', { roomCode: created.data.room.code, participantId: waitingId, nickname: 'Guest 5' })
    assert.equal(tookFreeSeat.ok, true)
    if (tookFreeSeat.ok) assert.equal(tookFreeSeat.data.room.participants.length, 5)
  } finally {
    await stopServer(server, clients)
  }
})
