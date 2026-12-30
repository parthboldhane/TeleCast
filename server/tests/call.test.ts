import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoomServer } from '../src/roomServer.js'
import type { RoomResult, RoomSnapshot } from '../src/roomServer.js'

const ORIGIN = 'http://localhost:5173'
type Client = Socket
const hostId = 'a96e7b78-2417-4e3d-9ea6-23d785225a18'
const guestId = 'ca76d5bc-e3b3-4b25-95da-36c0e9855203'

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

async function startServer() {
  const server = createRoomServer({ allowedOrigins: [ORIGIN], capacity: 2 })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  return { ...server, url: `http://127.0.0.1:${address.port}` }
}

test('call media state and WebRTC signals are scoped to connected room members', async () => {
  const server = await startServer()
  const clients: Client[] = []
  try {
    const host = await connect(server.url)
    clients.push(host)
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return
    assert.deepEqual(created.data.room.participants[0]?.mediaState, { microphone: false, camera: false })
    const guest = await connect(server.url)
    clients.push(guest)
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true)
    const outsider = await connect(server.url)
    clients.push(outsider)

    const stateUpdate = await request<{ mediaState: { microphone: boolean; camera: boolean } }>(host, 'call:media-state', {
      roomId: created.data.room.id, participantId: hostId, microphone: true, camera: false,
    })
    assert.equal(stateUpdate.ok, true)
    if (stateUpdate.ok) assert.deepEqual(stateUpdate.data.mediaState, { microphone: true, camera: false })
    const spoofedState = await request(guest, 'call:media-state', {
      roomId: created.data.room.id, participantId: hostId, microphone: true, camera: true,
    })
    assert.equal(spoofedState.ok, false)
    if (!spoofedState.ok) assert.equal(spoofedState.error.code, 'not-room-member')

    const signalId = 'f10e4535-ce5b-4077-a7dd-14bf78585377'
    const relayedPromise = new Promise<{ roomId: string; fromParticipantId: string; signalId: string }>((resolve) => guest.once('call:signal', resolve))
    const sent = await request<{ sent: true }>(host, 'call:signal', {
      roomId: created.data.room.id,
      participantId: hostId,
      targetParticipantId: guestId,
      signalId,
      signal: { type: 'offer', sdp: 'v=0\r\n' },
    })
    assert.equal(sent.ok, true)
    const relayed = await relayedPromise
    assert.equal(relayed.fromParticipantId, hostId)
    assert.equal(relayed.signalId, signalId)
    assert.equal(relayed.roomId, created.data.room.id)

    const outsiderSignal = await request(outsider, 'call:signal', {
      roomId: created.data.room.id, participantId: hostId, targetParticipantId: guestId,
      signalId: 'f10e4535-ce5b-4077-a7dd-14bf78585378', signal: { candidate: 'candidate:1' },
    })
    assert.equal(outsiderSignal.ok, false)
    if (!outsiderSignal.ok) assert.equal(outsiderSignal.error.code, 'not-room-member')
    const invalidSignal = await request(host, 'call:signal', {
      roomId: created.data.room.id, participantId: hostId, targetParticipantId: guestId,
      signalId: 'f10e4535-ce5b-4077-a7dd-14bf78585379', signal: { type: 'offer', sdp: 'x'.repeat(10_001) },
    })
    assert.equal(invalidSignal.ok, false)
    if (!invalidSignal.ok) assert.equal(invalidSignal.error.code, 'invalid-call-signal')
    const ice = await request<{ iceServers: Array<{ urls: string[] }> }>(guest, 'call:ice-config', { roomId: created.data.room.id, participantId: guestId })
    assert.equal(ice.ok, true)
    if (ice.ok) assert.ok(ice.data.iceServers.some((server) => server.urls.some((url) => url.startsWith('stun:'))))
  } finally {
    clients.forEach((client) => client.disconnect())
    await new Promise<void>((resolve) => server.io.close(() => resolve()))
  }
})
