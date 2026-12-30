import type { PlaybackState } from '../types/rooms'

export function estimateServerClockOffset(serverNow: number, clientNow: number): number {
  return serverNow - clientNow
}

export function getPlaybackTargetPosition(state: PlaybackState, clientNow: number, serverClockOffset: number): number {
  if (!state.playing || !state.videoId) return state.position
  const estimatedServerNow = clientNow + serverClockOffset
  return state.position + Math.max(0, estimatedServerNow - state.updatedAt) / 1000
}
