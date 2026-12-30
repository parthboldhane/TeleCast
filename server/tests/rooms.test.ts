import assert from 'node:assert/strict'
import { once } from 'node:events'
import test from 'node:test'
import { io, type Socket } from 'socket.io-client'
import { createRoomServer } from '../src/roomServer.js'
import type { RoomResult, RoomSnapshot } from '../src/roomServer.js'

const ALLOWED_ORIGIN = 'http://localhost:5173'
type Client = Socket

function connectClient(url: string, origin = ALLOWED_ORIGIN): Promise<Client> {
  const socket = io(url, {
    forceNew: true,
    reconnection: false,
    timeout: 2_000,
    transports: ['websocket'],
    extraHeaders: { Origin: origin },
  })
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket))
    socket.once('connect_error', (error) => {
      socket.disconnect()
      reject(error)
    })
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

async function startServer(options: { capacity?: number; emptyRoomTtlMs?: number; reconnectGraceMs?: number } = {}) {
  const server = createRoomServer({ allowedOrigins: [ALLOWED_ORIGIN], ...options })
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  return { ...server, url: `http://127.0.0.1:${address.port}` }
}

async function stopServer(server: Awaited<ReturnType<typeof startServer>>, clients: Client[]) {
  for (const client of clients) client.disconnect()
  await new Promise<void>((resolve) => server.io.close(() => resolve()))
}

test('two clients create, join, reconnect, and enforce creator-only close', async () => {
  const server = await startServer({ capacity: 2, reconnectGraceMs: 700 })
  const clients: Client[] = []
  try {
    const host = await connectClient(server.url)
    clients.push(host)
    const hostId = 'a96e7b78-2417-4e3d-9ea6-23d785225a18'
    const invalidNickname = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', {
      participantId: hostId,
      nickname: 'x'.repeat(33),
    })
    assert.equal(invalidNickname.ok, false)

    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', {
      participantId: hostId,
      nickname: 'Host',
    })
    assert.equal(created.ok, true)
    if (!created.ok) return
    assert.match(created.data.room.id, /^[0-9a-f-]{36}$/i)
    assert.match(created.data.room.code, /^[A-HJ-NP-Z2-9]{8}$/)
    assert.equal(created.data.room.participants.length, 1)
    assert.equal(created.data.room.participants[0]?.isHost, true)
    assert.equal(JSON.stringify(created.data.room).includes(created.data.hostToken), false)

    const guest = await connectClient(server.url)
    clients.push(guest)
    const guestId = 'ca76d5bc-e3b3-4b25-95da-36c0e9855203'
    const invalidCode = await request<{ room: RoomSnapshot }>(guest, 'room:join', {
      roomCode: 'BAD', participantId: guestId, nickname: 'Guest',
    })
    assert.equal(invalidCode.ok, false)
    if (!invalidCode.ok) assert.equal(invalidCode.error.code, 'invalid-room-code')

    const joinedNotice = waitForEvent<{ kind: string; nickname: string }>(host, 'room:notice', (notice) => notice.kind === 'joined' && notice.nickname === 'Guest')
    const joined = await request<{ room: RoomSnapshot }>(guest, 'room:join', {
      roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest',
    })
    assert.equal(joined.ok, true)
    if (!joined.ok) return
    await joinedNotice
    assert.equal(joined.data.room.participants.length, 2)
    assert.equal('hostToken' in joined.data, false)

    const guestClose = await request<{ closed: true }>(guest, 'room:close', {
      roomId: created.data.room.id, participantId: guestId, hostToken: created.data.hostToken,
    })
    assert.equal(guestClose.ok, false)
    if (!guestClose.ok) assert.equal(guestClose.error.code, 'not-host')
    const forgedHostClose = await request<{ closed: true }>(guest, 'room:close', {
      roomId: created.data.room.id, participantId: hostId, hostToken: 'x'.repeat(43),
    })
    assert.equal(forgedHostClose.ok, false)
    if (!forgedHostClose.ok) assert.equal(forgedHostClose.error.code, 'not-host')

    const offlineState = waitForEvent<RoomSnapshot>(host, 'room:state', (state) => state.participants.some((participant) => participant.id === guestId && !participant.connected))
    guest.disconnect()
    await offlineState
    const guestReconnect = await connectClient(server.url)
    clients.push(guestReconnect)
    const reconnectNotice = waitForEvent<{ kind: string; nickname: string }>(host, 'room:notice', (notice) => notice.kind === 'reconnected' && notice.nickname === 'Guest')
    const rejoined = await request<{ room: RoomSnapshot }>(guestReconnect, 'room:join', {
      roomCode: created.data.room.code, participantId: guestId, nickname: 'Guest',
    })
    assert.equal(rejoined.ok, true)
    if (!rejoined.ok) return
    await reconnectNotice
    assert.equal(rejoined.data.room.participants.length, 2)
    assert.equal(rejoined.data.room.participants.filter((participant) => participant.id === guestId).length, 1)

    const thirdClient = await connectClient(server.url)
    clients.push(thirdClient)
    const full = await request<{ room: RoomSnapshot }>(thirdClient, 'room:join', {
      roomCode: created.data.room.code,
      participantId: '4b210db3-18ca-43b5-a3f7-9607cb9d6dd9',
      nickname: 'Third',
    })
    assert.equal(full.ok, false)
    if (!full.ok) assert.equal(full.error.code, 'room-full')

    const closedNotice = waitForEvent<{ reason: string }>(guestReconnect, 'room:closed', (message) => message.reason === 'closed')
    const closed = await request<{ closed: true }>(host, 'room:close', {
      roomId: created.data.room.id, participantId: hostId, hostToken: created.data.hostToken,
    })
    assert.equal(closed.ok, true)
    await closedNotice
    const closedJoin = await request<{ room: RoomSnapshot }>(thirdClient, 'room:join', {
      roomCode: created.data.room.code,
      participantId: '6e38f787-0341-4873-b4e6-242e73f39de5',
      nickname: 'Late guest',
    })
    assert.equal(closedJoin.ok, false)
    if (!closedJoin.ok) assert.equal(closedJoin.error.code, 'room-closed')
  } finally {
    await stopServer(server, clients)
  }
})

test('refreshing with the same participant ID reclaims the existing room slot', async () => {
  const server = await startServer({ capacity: 2 })
  const clients: Client[] = []
  try {
    const original = await connectClient(server.url)
    clients.push(original)
    const participantId = 'd31120b9-4346-45b4-9e7b-3be9efbe2722'
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(original, 'room:create', { participantId, nickname: 'Refresh Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return

    const refreshed = await connectClient(server.url)
    clients.push(refreshed)
    const replacedNotice = new Promise<{ code: string }>((resolve) => original.once('room:session-replaced', resolve))
    const joined = await request<{ room: RoomSnapshot }>(refreshed, 'room:join', {
      roomCode: created.data.room.code, participantId, nickname: 'Refresh Host',
    })
    assert.equal(joined.ok, true)
    if (!joined.ok) return
    assert.equal(joined.data.room.participants.length, 1)
    assert.equal(joined.data.room.participants[0]?.id, participantId)
    assert.equal((await replacedNotice).code, created.data.room.code)
    const close = await request<{ closed: true }>(refreshed, 'room:close', {
      roomId: created.data.room.id, participantId, hostToken: created.data.hostToken,
    })
    assert.equal(close.ok, true)
  } finally {
    await stopServer(server, clients)
  }
})

test('rejects a Socket.IO connection from an origin outside the CORS allowlist', async () => {
  const server = await startServer()
  const clients: Client[] = []
  try {
    await assert.rejects(connectClient(server.url, 'https://unapproved.example'))
  } finally {
    await stopServer(server, clients)
  }
})

test('default local CORS accepts both localhost and 127.0.0.1 Vite origins', async () => {
  const previousCorsOrigins = process.env.CORS_ORIGINS
  delete process.env.CORS_ORIGINS
  const server = createRoomServer()
  if (previousCorsOrigins === undefined) delete process.env.CORS_ORIGINS
  else process.env.CORS_ORIGINS = previousCorsOrigins
  server.httpServer.listen(0, '127.0.0.1')
  await once(server.httpServer, 'listening')
  const address = server.httpServer.address()
  assert.ok(address && typeof address !== 'string')
  const clients: Client[] = []
  try {
    clients.push(await connectClient(`http://127.0.0.1:${address.port}`, 'http://localhost:5173'))
    clients.push(await connectClient(`http://127.0.0.1:${address.port}`, 'http://127.0.0.1:5173'))
  } finally {
    await stopServer({ ...server, url: `http://127.0.0.1:${address.port}` }, clients)
  }
})

test('exposes a healthy response for deployment health checks', async () => {
  const server = await startServer()
  try {
    const response = await fetch(`${server.url}/health`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { status: 'ok' })
  } finally {
    await stopServer(server, [])
  }
})

test('room becomes expired after it is empty for the configured interval', async () => {
  const server = await startServer({ emptyRoomTtlMs: 60 })
  const clients: Client[] = []
  try {
    const host = await connectClient(server.url)
    clients.push(host)
    const participantId = '24d93de2-04a5-4262-9ac1-06106c815763'
    const created = await request<{ room: RoomSnapshot; hostToken: string }>(host, 'room:create', { participantId, nickname: 'Host' })
    assert.equal(created.ok, true)
    if (!created.ok) return
    await request<{ left: true }>(host, 'room:leave', { roomId: created.data.room.id, participantId })
    await new Promise((resolve) => setTimeout(resolve, 90))
    const joiner = await connectClient(server.url)
    clients.push(joiner)
    const expired = await request<{ room: RoomSnapshot }>(joiner, 'room:join', {
      roomCode: created.data.room.code,
      participantId: '064bc586-a1ed-4df8-8992-f82e58bf33d2',
      nickname: 'Friend',
    })
    assert.equal(expired.ok, false)
    if (!expired.ok) assert.equal(expired.error.code, 'room-expired')
  } finally {
    await stopServer(server, clients)
  }
})
