import assert from 'node:assert/strict'
import test from 'node:test'
import { clearRoomCodeFromUrl, createRoomInvitationUrl, readRoomCodeFromUrl } from '../../src/utils/roomLinks.ts'

test('reads path invitations and legacy query invitations', () => {
  assert.equal(readRoomCodeFromUrl(new URL('https://telecast.example/room/7k2m9r4b')), '7K2M9R4B')
  assert.equal(readRoomCodeFromUrl(new URL('https://telecast.example/?room=7k2m9r4b')), '7K2M9R4B')
  assert.equal(readRoomCodeFromUrl(new URL('https://telecast.example/room/not-a-code')), '')
})

test('creates a root-origin room link and clears its invite path', () => {
  assert.equal(createRoomInvitationUrl('https://telecast.example', '7k2m9r4b'), 'https://telecast.example/room/7K2M9R4B')
  assert.equal(clearRoomCodeFromUrl(new URL('https://telecast.example/room/7K2M9R4B?source=share#top')), '/?source=share#top')
})
