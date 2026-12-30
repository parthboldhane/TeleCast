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

test('reactions validate, broadcast ephemeral events to room members, and rate limit senders', async () => {
  const server = await startServer()
  const clients: Client[] = []
  try {
    const host = await connect(server.url)
    clients.push(host)
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Room Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return
    const guest = await connect(server.url)
    clients.push(guest)
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Room Guest' })
    assert.equal(joined.ok, true)
    const outsider = await connect(server.url)
    clients.push(outsider)

    const received: Array<{ roomId: string; senderId: string; senderNickname: string; emoji: string }> = []
    host.on('reaction:show', (reaction) => received.push(reaction))
    guest.on('reaction:show', (reaction) => received.push(reaction))
    const emojis = ['😱', '👻', '😨', '😂', '❤️', '😭', '😮', '👏', '🔥']
    for (let index = 0; index < emojis.length; index += 1) {
      const sender = index % 2 === 0 ? host : guest
      const response = await request<{ accepted: true }>(sender, 'reaction:send', { roomId: created.data.room.id, emoji: emojis[index] })
      assert.equal(response.ok, true)
    }
    for (let attempt = 0; received.length < emojis.length * 2 && attempt < 100; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(received.length, emojis.length * 2)
    assert.ok(received.some((reaction) => reaction.senderId === hostId && reaction.senderNickname === 'Room Host'))
    assert.ok(received.some((reaction) => reaction.senderId === guestId && reaction.senderNickname === 'Room Guest'))
    assert.ok(received.every((reaction) => reaction.roomId === created.data.room.id))

    const invalid = await request(guest, 'reaction:send', { roomId: created.data.room.id, emoji: '💯' })
    assert.equal(invalid.ok, false)
    if (!invalid.ok) assert.equal(invalid.error.code, 'invalid-reaction')
    const unauthorized = await request(outsider, 'reaction:send', { roomId: created.data.room.id, emoji: '🔥' })
    assert.equal(unauthorized.ok, false)
    if (!unauthorized.ok) assert.equal(unauthorized.error.code, 'not-room-member')

    const accepted = await request(host, 'reaction:send', { roomId: created.data.room.id, emoji: '😱' })
    assert.equal(accepted.ok, true)
    const rateLimited = await request(host, 'reaction:send', { roomId: created.data.room.id, emoji: '😱' })
    assert.equal(rateLimited.ok, false)
    if (!rateLimited.ok) assert.equal(rateLimited.error.code, 'reaction-rate-limited')
    assert.equal('reactions' in created.data.room, false)
  } finally {
    clients.forEach((client) => client.disconnect())
    await new Promise<void>((resolve) => server.io.close(() => resolve()))
  }
})
