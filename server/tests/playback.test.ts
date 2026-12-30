import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoomServer } from '../src/roomServer.js'
import type { RoomResult, RoomSnapshot } from '../src/roomServer.js'

const ORIGIN = 'http://localhost:5173'
type Client = Socket

function connect(url: string): Promise<Client> {
  const socket = io(url, { forceNew: true, reconnection: false, timeout: 2_000, transports: ['websocket'], extraHeaders: { Origin: ORIGIN } })
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', reject)
  })
}

function request<T>(socket: Client, event: string, payload: unknown) {
  return socket.timeout(2_000).emitWithAck(event, payload) as Promise<RoomResult<T>>
}

function waitForState(socket: Client, videoId: string, version: number) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('playback:state', listener)
      reject(new Error('Timed out waiting for playback state'))
    }, 2_000)
    const listener = (message: { playback: { videoId: string | null; version: number } }) => {
      if (message.playback.videoId !== videoId || message.playback.version < version) return
      clearTimeout(timer)
      socket.off('playback:state', listener)
      resolve()
    }
    socket.on('playback:state', listener)
  })
}

function waitForYouTubePanel(socket: Client) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:state', listener)
      reject(new Error('Timed out waiting for shared YouTube panel'))
    }, 2_000)
    const listener = (room: RoomSnapshot) => {
      if (room.activePanel !== 'youtube') return
      clearTimeout(timer)
      socket.off('room:state', listener)
      resolve()
    }
    socket.on('room:state', listener)
  })
}

test('members share validated video and latest playback commands with late joiners', async () => {
  const server = createRoomServer({ allowedOrigins: [ORIGIN], capacity: 3 })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  const clients: Client[] = []
  try {
    const host = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(host)
    const hostId = 'a96e7b78-2417-4e3d-9ea6-23d785225a18'
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId: hostId, nickname: 'Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return

    const guest = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(guest)
    const guestId = 'ca76d5bc-e3b3-4b25-95da-36c0e9855203'
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true)

    assert.equal(created.data.room.activePanel, 'room')
    const panelNotice = waitForYouTubePanel(guest)
    const opened = await request<{ activePanel: 'youtube' }>(host, 'room:open-youtube', { roomId: created.data.room.id, participantId: hostId })
    assert.equal(opened.ok, true)
    await panelNotice

    const invalid = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:load-video', { roomId: created.data.room.id, participantId: hostId, url: 'https://youtube.com.evil.test/watch?v=M7lc1UVf-VE' })
    assert.equal(invalid.ok, false)
    if (!invalid.ok) assert.equal(invalid.error.code, 'invalid-video-url')

    const videoId = 'M7lc1UVf-VE'
    const loadNotice = waitForState(guest, videoId, 1)
    const loaded = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:load-video', { roomId: created.data.room.id, participantId: hostId, url: `https://youtu.be/${videoId}` })
    assert.equal(loaded.ok, true)
    if (!loaded.ok) return
    await loadNotice
    assert.equal(loaded.data.playback.videoId, videoId)
    assert.equal(loaded.data.playback.playing, false)

    const playNotice = waitForState(host, videoId, 2)
    const played = await request<{ playback: RoomSnapshot['playback'] }>(guest, 'playback:command', { roomId: created.data.room.id, participantId: guestId, action: 'play', position: 12 })
    assert.equal(played.ok, true)
    if (!played.ok) return
    await playNotice
    assert.equal(played.data.playback.playing, true)
    assert.equal(played.data.playback.position, 12)

    const paused = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:command', { roomId: created.data.room.id, participantId: hostId, action: 'pause', position: 18 })
    assert.equal(paused.ok, true)
    if (!paused.ok) return
    assert.equal(paused.data.playback.playing, false)
    assert.ok(paused.data.playback.position >= 18)

    const sought = await request<{ playback: RoomSnapshot['playback'] }>(guest, 'playback:command', { roomId: created.data.room.id, participantId: guestId, action: 'seek', position: 35 })
    assert.equal(sought.ok, true)
    if (!sought.ok) return
    assert.equal(sought.data.playback.position, 35)

    const outsider = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(outsider)
    const unauthorized = await request<{ playback: RoomSnapshot['playback'] }>(outsider, 'playback:command', { roomId: created.data.room.id, participantId: hostId, action: 'play' })
    assert.equal(unauthorized.ok, false)
    if (!unauthorized.ok) assert.equal(unauthorized.error.code, 'not-room-member')

    const lateJoiner = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(lateJoiner)
    const lateId = '4b210db3-18ca-43b5-a3f7-9607cb9d6dd9'
    const late = await request<{ room: RoomSnapshot }>(lateJoiner, 'room:join', { roomCode: created.data.room.code, participantId: lateId, nickname: 'Late' })
    assert.equal(late.ok, true)
    if (late.ok) {
      assert.equal(late.data.room.activePanel, 'youtube')
      assert.equal(late.data.room.playback.videoId, videoId)
      assert.equal(late.data.room.playback.position, 35)
      assert.equal(late.data.room.playback.playing, false)
    }
  } finally {
    for (const client of clients) client.disconnect()
    await new Promise<void>((resolve) => server.io.close(() => resolve()))
  }
})
