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

function waitForSignal(socket: Client, signalId: string) {
  return new Promise<{ fromParticipantId: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('screen-share:signal', listener)
      reject(new Error('Timed out waiting for relayed screen-share signal'))
    }, 2_000)
    const listener = (message: { signalId: string; fromParticipantId: string }) => {
      if (message.signalId !== signalId) return
      clearTimeout(timer)
      socket.off('screen-share:signal', listener)
      resolve(message)
    }
    socket.on('screen-share:signal', listener)
  })
}

function waitForShareState(socket: Client, sharerId: string | null) {
  return new Promise<RoomSnapshot>((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('room:state', listener)
      reject(new Error('Timed out waiting for screen-share room state'))
    }, 2_000)
    const listener = (room: RoomSnapshot) => {
      if ((room.screenShare?.sharerId ?? null) !== sharerId) return
      clearTimeout(timer)
      socket.off('room:state', listener)
      resolve(room)
    }
    socket.on('room:state', listener)
  })
}

test('screen sharing enforces one sharer and relays WebRTC signals only to room peers', async () => {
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
    const created = await request<{ room: RoomSnapshot }>(host, 'room:create', { participantId: hostId, nickname: 'Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return

    const guest = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(guest)
    const guestId = 'ca76d5bc-e3b3-4b25-95da-36c0e9855203'
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(joined.ok, true)
    const third = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(third)
    const thirdId = '4b210db3-18ca-43b5-a3f7-9607cb9d6dd9'
    await request<{ room: RoomSnapshot }>(third, 'room:join', { roomCode: created.data.room.code, participantId: thirdId, nickname: 'Third' })

    const video = await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:load-video', { roomId: created.data.room.id, participantId: hostId, url: 'https://youtu.be/M7lc1UVf-VE' })
    assert.equal(video.ok, true)
    await request<{ playback: RoomSnapshot['playback'] }>(host, 'playback:command', { roomId: created.data.room.id, participantId: hostId, action: 'play', position: 15 })

    const started = await request<{ sharing: { sharerId: string } }>(host, 'screen-share:start', { roomId: created.data.room.id, participantId: hostId })
    assert.equal(started.ok, true)
    if (!started.ok) return
    assert.equal(started.data.sharing.sharerId, hostId)
    const pausedRoom = await request<{ room: RoomSnapshot }>(guest, 'room:join', { roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest' })
    assert.equal(pausedRoom.ok, true)
    if (pausedRoom.ok) {
      assert.equal(pausedRoom.data.room.screenShare?.sharerId, hostId)
      assert.equal(pausedRoom.data.room.playback.playing, false)
      assert.ok(pausedRoom.data.room.playback.position >= 15)
    }
    const competing = await request<{ sharing: { sharerId: string } }>(guest, 'screen-share:start', { roomId: created.data.room.id, participantId: guestId })
    assert.equal(competing.ok, false)
    if (!competing.ok) assert.equal(competing.error.code, 'screen-share-active')

    const signalId = '54ed5a6d-a7d3-47ca-a451-1f82e0285738'
    const relayed = waitForSignal(host, signalId)
    const offer = await request<{ sent: true }>(guest, 'screen-share:signal', {
      roomId: created.data.room.id,
      participantId: guestId,
      targetParticipantId: hostId,
      signalId,
      signal: { type: 'offer', sdp: 'v=0\r\n' },
    })
    assert.equal(offer.ok, true)
    assert.equal((await relayed).fromParticipantId, guestId)

    const crossPeer = await request<{ sent: true }>(guest, 'screen-share:signal', {
      roomId: created.data.room.id,
      participantId: guestId,
      targetParticipantId: thirdId,
      signalId: '54ed5a6d-a7d3-47ca-a451-1f82e0285739',
      signal: { candidate: 'candidate:1 1 udp 1 127.0.0.1 5000 typ host', sdpMid: '0', sdpMLineIndex: 0 },
    })
    assert.equal(crossPeer.ok, false)

    const invalidSignal = await request<{ sent: true }>(guest, 'screen-share:signal', {
      roomId: created.data.room.id,
      participantId: guestId,
      targetParticipantId: hostId,
      signalId: '54ed5a6d-a7d3-47ca-a451-1f82e0285740',
      signal: { type: 'offer', sdp: 'x'.repeat(11_000) },
    })
    assert.equal(invalidSignal.ok, false)
    if (!invalidSignal.ok) assert.equal(invalidSignal.error.code, 'invalid-screen-share-signal')

    const stopped = await request<{ stopped: boolean }>(guest, 'screen-share:stop', { roomId: created.data.room.id, participantId: guestId })
    assert.equal(stopped.ok, true)
    if (stopped.ok) assert.equal(stopped.data.stopped, true)
    const inactiveSignal = await request<{ sent: true }>(guest, 'screen-share:signal', {
      roomId: created.data.room.id,
      participantId: guestId,
      targetParticipantId: hostId,
      signalId: '54ed5a6d-a7d3-47ca-a451-1f82e0285741',
      signal: { type: 'offer', sdp: 'v=0\r\n' },
    })
    assert.equal(inactiveSignal.ok, false)
    if (!inactiveSignal.ok) assert.equal(inactiveSignal.error.code, 'screen-share-inactive')

    const outsider = await connect(`http://127.0.0.1:${address.port}`)
    clients.push(outsider)
    const restarted = await request<{ sharing: { sharerId: string } }>(host, 'screen-share:start', { roomId: created.data.room.id, participantId: hostId })
    assert.equal(restarted.ok, true)
    const unauthorized = await request<{ sent: true }>(outsider, 'screen-share:signal', {
      roomId: created.data.room.id,
      participantId: hostId,
      targetParticipantId: guestId,
      signalId: '54ed5a6d-a7d3-47ca-a451-1f82e0285742',
      signal: { type: 'offer', sdp: 'v=0\r\n' },
    })
    assert.equal(unauthorized.ok, false)
    if (!unauthorized.ok) assert.equal(unauthorized.error.code, 'not-room-member')

    const shareCleared = waitForShareState(guest, null)
    host.disconnect()
    assert.equal((await shareCleared).screenShare, null)
  } finally {
    for (const client of clients) client.disconnect()
    await new Promise<void>((resolve) => server.io.close(() => resolve()))
  }
})
