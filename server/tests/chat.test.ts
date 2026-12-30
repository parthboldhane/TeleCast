import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoomServer } from '../src/roomServer.js'
import type { ChatMessage, RoomResult, RoomSnapshot } from '../src/roomServer.js'

const ORIGIN = 'http://localhost:5173'
type Client = Socket
const hostId = 'a96e7b78-2417-4e3d-9ea6-23d785225a18'
const guestId = 'ca76d5bc-e3b3-4b25-95da-36c0e9855203'
const lateId = '5a9d63fd-8384-4f3b-8858-c4cf698c0204'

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

async function startServer(options: { chatRateLimitMax?: number; chatRateLimitWindowMs?: number; capacity?: number } = {}) {
  const server = createRoomServer({ allowedOrigins: [ORIGIN], ...options })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  return { ...server, url: `http://127.0.0.1:${address.port}` }
}

async function stop(server: Awaited<ReturnType<typeof startServer>>, clients: Client[]) {
  clients.forEach((client) => client.disconnect())
  await new Promise<void>((resolve) => server.io.close(() => resolve()))
}

test('chat uses room-session identity, broadcasts plain messages, and validates input and rate', async () => {
  const server = await startServer({ chatRateLimitMax: 2, chatRateLimitWindowMs: 10_000 })
  const clients: Client[] = []
  try {
    const host = await connect(server.url)
    clients.push(host)
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Actual Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return
    const guest = await connect(server.url)
    clients.push(guest)
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true)
    const outsider = await connect(server.url)
    clients.push(outsider)
    const unauthorized = await request(outsider, 'chat:send', { roomId: created.data.room.id, text: 'not in room' })
    assert.equal(unauthorized.ok, false)
    if (!unauthorized.ok) assert.equal(unauthorized.error.code, 'not-room-member')

    const received = new Promise<ChatMessage>((resolve) => host.once('chat:message', resolve))
    const sent = await request<{ message: ChatMessage }>(guest, 'chat:send', {
      roomId: created.data.room.id, text: 'hello <b>room</b>', senderId: hostId, nickname: 'Forged Host',
    })
    assert.equal(sent.ok, true)
    if (!sent.ok) return
    assert.equal(sent.data.message.senderId, guestId)
    assert.equal(sent.data.message.senderNickname, 'Guest')
    assert.equal(sent.data.message.text, 'hello <b>room</b>')
    assert.equal((await received).id, sent.data.message.id)

    const blank = await request(guest, 'chat:send', { roomId: created.data.room.id, text: ' \n ' })
    assert.equal(blank.ok, false)
    if (!blank.ok) assert.equal(blank.error.code, 'invalid-chat-message')
    const tooLong = await request(guest, 'chat:send', { roomId: created.data.room.id, text: 'x'.repeat(501) })
    assert.equal(tooLong.ok, false)
    if (!tooLong.ok) assert.equal(tooLong.error.code, 'invalid-chat-message')
    const second = await request(guest, 'chat:send', { roomId: created.data.room.id, text: 'second' })
    assert.equal(second.ok, true)
    const limited = await request(guest, 'chat:send', { roomId: created.data.room.id, text: 'third' })
    assert.equal(limited.ok, false)
    if (!limited.ok) assert.equal(limited.error.code, 'chat-rate-limited')
  } finally {
    await stop(server, clients)
  }
})

test('chat history is capped at 100 and included once for late joiners and reconnects', async () => {
  const server = await startServer({ chatRateLimitMax: 200, capacity: 3 })
  const clients: Client[] = []
  try {
    const host = await connect(server.url)
    clients.push(host)
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return
    const guest = await connect(server.url)
    clients.push(guest)
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true)
    for (let i = 0; i < 101; i += 1) {
      const sent = await request<{ message: ChatMessage }>(host, 'chat:send', { roomId: created.data.room.id, text: `message ${i}` })
      assert.equal(sent.ok, true)
    }
    const late = await connect(server.url)
    clients.push(late)
    const lateJoin = await request<{ room: RoomSnapshot }>(late, 'room:join', { roomCode: created.data.room.code, participantId: lateId, nickname: 'Late' })
    assert.equal(lateJoin.ok, true)
    if (!lateJoin.ok) return
    const messages = lateJoin.data.room.messages
    assert.equal(messages.length, 100)
    assert.equal(messages[0]?.text, 'message 1')
    assert.equal(messages[99]?.text, 'message 100')
    assert.equal(new Set(messages.map((message) => message.id)).size, 100)

    guest.disconnect()
    const reconnected = await connect(server.url)
    clients.push(reconnected)
    const reconnectJoin = await request<{ room: RoomSnapshot }>(reconnected, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(reconnectJoin.ok, true)
    if (reconnectJoin.ok) assert.equal(new Set(reconnectJoin.data.room.messages.map((message) => message.id)).size, 100)
  } finally {
    await stop(server, clients)
  }
})
