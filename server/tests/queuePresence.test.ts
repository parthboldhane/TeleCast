import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoomServer } from '../src/roomServer.js'
import type { RoomResult, RoomSnapshot } from '../src/roomServer.js'

const ORIGIN = 'http://localhost:5173'
const hostId = 'a96e7b78-2417-4e3d-9ea6-23d785225a18'
const guestId = 'ca76d5bc-e3b3-4b25-95da-36c0e9855203'
type Client = Socket
type Server = ReturnType<typeof createRoomServer> & { url: string }

function connect(url: string) {
  const socket = io(url, { forceNew: true, reconnection: false, timeout: 2_000, transports: ['websocket'], extraHeaders: { Origin: ORIGIN } })
  return new Promise<Client>((resolve, reject) => { socket.once('connect', () => resolve(socket)); socket.once('connect_error', reject) })
}
function request<T>(socket: Client, event: string, payload: unknown) { return socket.timeout(2_000).emitWithAck(event, payload) as Promise<RoomResult<T>> }
async function start(options: { queueRateLimitMax?: number } = {}): Promise<Server> {
  const server = createRoomServer({ allowedOrigins: [ORIGIN], capacity: 2, ...options })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  return { ...server, url: `http://127.0.0.1:${address.port}` }
}
async function stop(server: Server, clients: Client[]) { clients.forEach((client) => client.disconnect()); await new Promise<void>((resolve) => server.io.close(() => resolve())) }

test('queue validates YouTube URLs, caps at 20, and advances once when both players end', async () => {
  const server = await start({ queueRateLimitMax: 30 })
  const clients: Client[] = []
  try {
    const host = await connect(server.url); clients.push(host)
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Host' })
    assert.equal(created.ok, true); if (!created.ok) return
    const guest = await connect(server.url); clients.push(guest)
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true); if (!joined.ok) return
    const roomId = created.data.room.id
    const invalid = await request(host, 'queue:add', { roomId, participantId: hostId, url: 'https://youtube.com.evil.test/watch?v=M7lc1UVf-VE' })
    assert.equal(invalid.ok, false)
    let firstQueueId = ''
    for (let index = 0; index < 20; index += 1) {
      const added = await request<{ item: RoomSnapshot['queue'][number] }>(host, 'queue:add', { roomId, participantId: hostId, url: `https://youtu.be/M7lc1UVf-VE?list=${index}` })
      assert.equal(added.ok, true)
      if (added.ok && index === 0) firstQueueId = added.data.item.id
    }
    const full = await request(guest, 'queue:add', { roomId, participantId: guestId, url: 'https://youtu.be/M7lc1UVf-VE' })
    assert.equal(full.ok, false); if (!full.ok) assert.equal(full.error.code, 'queue-full')
    const removedFromQueue = await request<{ removed: true }>(guest, 'queue:remove', { roomId, participantId: guestId, itemId: firstQueueId })
    assert.equal(removedFromQueue.ok, true)
    const addedAgain = await request(guest, 'queue:add', { roomId, participantId: guestId, url: 'https://youtu.be/aqz-KE-bpKQ' })
    assert.equal(addedAgain.ok, true)
    const started = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:load-video', { roomId, participantId: hostId, url: 'https://youtu.be/aqz-KE-bpKQ' })
    assert.equal(started.ok, true); if (!started.ok) return
    const playing = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:command', { roomId, participantId: hostId, action: 'play', position: 0 })
    assert.equal(playing.ok, true); if (!playing.ok) return
    const expected = playing.data.playback
    const endPayload = { roomId, participantId: hostId, videoId: expected.videoId, version: expected.version }
    const changedRoom = new Promise<RoomSnapshot>((resolve) => guest.once('room:state', resolve))
    const first = await request<{ playback: RoomSnapshot['playback']; advanced: boolean }>(host, 'queue:ended', endPayload)
    const afterAdvance = await changedRoom
    const duplicate = await request<{ playback: RoomSnapshot['playback']; advanced: boolean }>(guest, 'queue:ended', { ...endPayload, participantId: guestId })
    assert.equal(first.ok, true); assert.equal(duplicate.ok, true)
    if (first.ok && duplicate.ok) {
      assert.equal(first.data.advanced, true)
      assert.equal(duplicate.data.advanced, false)
      assert.equal(first.data.playback.videoId, 'M7lc1UVf-VE')
      assert.equal(first.data.playback.playing, true)
      assert.equal(afterAdvance.queue.length, 19)
    }
  } finally { await stop(server, clients) }
})

test('ping is measured for room members; host removal is verified and blocks rejoin; typing clears on send', async () => {
  const server = await start()
  const clients: Client[] = []
  try {
    const host = await connect(server.url); clients.push(host)
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Host' })
    assert.equal(created.ok, true); if (!created.ok) return
    const guest = await connect(server.url); clients.push(guest)
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true); if (!joined.ok) return
    const roomId = created.data.room.id
    const measured = await guest.timeout(2_000).emitWithAck('ping:measure', { roomId, participantId: guestId }) as { ok: boolean }
    assert.equal(measured.ok, true)
    const pingState = new Promise<RoomSnapshot>((resolve) => host.once('room:state', resolve))
    guest.emit('ping:report', { roomId, pingMs: 84 })
    const state = await pingState
    assert.equal(state.participants.find((person) => person.id === guestId)?.pingMs, 84)

    const typing = new Promise<{ isTyping: boolean }>((resolve) => host.once('chat:typing', resolve))
    guest.emit('chat:typing', { roomId, isTyping: true })
    assert.equal((await typing).isTyping, true)
    const stoppedTyping = new Promise<{ isTyping: boolean }>((resolve) => host.once('chat:typing', resolve))
    await request(guest, 'chat:send', { roomId, text: 'hello' })
    assert.equal((await stoppedTyping).isTyping, false)

    const wrongHost = await request(guest, 'room:remove-participant', { roomId, participantId: guestId, hostToken: 'x'.repeat(32), targetParticipantId: hostId })
    assert.equal(wrongHost.ok, false); if (!wrongHost.ok) assert.equal(wrongHost.error.code, 'not-host')

    const removed = await request<{ removed: true }>(host, 'room:remove-participant', { roomId, participantId: hostId, hostToken: created.data.hostToken, targetParticipantId: guestId })
    assert.equal(removed.ok, true)
    guest.disconnect()
    const replacement = await connect(server.url); clients.push(replacement)
    const rejoin = await request(replacement, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(rejoin.ok, false); if (!rejoin.ok) assert.equal(rejoin.error.code, 'participant-removed')
    const outsider = await connect(server.url); clients.push(outsider)
    const forgedRemoval = await request(outsider, 'room:remove-participant', { roomId, participantId: hostId, hostToken: created.data.hostToken, targetParticipantId: hostId })
    assert.equal(forgedRemoval.ok, false)
  } finally { await stop(server, clients) }
})
