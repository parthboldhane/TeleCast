import assert from 'node:assert/strict'
import test from 'node:test'
import { estimateServerClockOffset, getPlaybackTargetPosition } from '../../src/utils/playbackMath.ts'
import type { PlaybackState } from '../src/roomServer.js'

const baseState: PlaybackState = {
  videoId: 'M7lc1UVf-VE',
  playing: true,
  position: 42,
  updatedAt: 200_000,
  serverNow: 200_000,
  version: 7,
}

test('projects playing position with the server clock offset', () => {
  const clientNow = 1_700_000_000_000
  const serverNow = 200_750
  const offset = estimateServerClockOffset(serverNow, clientNow)
  assert.equal(getPlaybackTargetPosition(baseState, clientNow, offset), 42.75)
})

test('keeps paused position fixed and never projects backward', () => {
  const paused = { ...baseState, playing: false }
  assert.equal(getPlaybackTargetPosition(paused, 1_700_000_000_000, -1_699_999_800_000), 42)
  assert.equal(getPlaybackTargetPosition(baseState, 1_700_000_000_000, -1_699_999_900_000), 42)
})
