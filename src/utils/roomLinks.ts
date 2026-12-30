const ROOM_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/i

export function readRoomCodeFromUrl(url: URL): string {
  const pathMatch = url.pathname.match(/^\/room\/([A-HJ-NP-Z2-9]{8})\/?$/i)
  if (pathMatch?.[1]) return pathMatch[1].toUpperCase()
  const queryCode = url.searchParams.get('room')?.trim() ?? ''
  return ROOM_CODE_PATTERN.test(queryCode) ? queryCode.toUpperCase() : ''
}

export function createRoomInvitationUrl(origin: string, roomCode: string): string {
  const url = new URL(origin)
  url.pathname = `/room/${roomCode.toUpperCase()}`
  url.searchParams.delete('room')
  return url.toString()
}

export function clearRoomCodeFromUrl(url: URL): string {
  url.searchParams.delete('room')
  if (/^\/room\/[A-HJ-NP-Z2-9]{8}\/?$/i.test(url.pathname)) url.pathname = '/'
  return `${url.pathname}${url.search}${url.hash}`
}
