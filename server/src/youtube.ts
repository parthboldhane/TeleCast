const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
])

export function parseYouTubeVideoId(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 2048) return null
  try {
    const url = new URL(input.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null

    const pathParts = url.pathname.split('/').filter(Boolean)
    let videoId: string | null = null
    if (url.hostname.toLowerCase() === 'youtu.be') {
      videoId = pathParts[0] ?? null
    } else if (pathParts.length === 2 && ['shorts', 'embed'].includes(pathParts[0]?.toLowerCase() ?? '')) {
      videoId = pathParts[1] ?? null
    } else if (url.pathname === '/watch' || url.pathname === '/watch/') {
      videoId = url.searchParams.get('v')
    }

    return videoId && VIDEO_ID_PATTERN.test(videoId) ? videoId : null
  } catch {
    return null
  }
}
