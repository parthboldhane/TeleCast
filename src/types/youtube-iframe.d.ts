export {}

declare global {
  namespace YT {
    const PlayerState: {
      UNSTARTED: -1
      ENDED: 0
      PLAYING: 1
      PAUSED: 2
      BUFFERING: 3
      CUED: 5
    }

    type PlayerEvent = { target: Player }
    type StateChangeEvent = PlayerEvent & { data: number }
    type ErrorEvent = PlayerEvent & { data: number }

    type PlayerOptions = {
      width?: string | number
      height?: string | number
      playerVars?: Record<string, number | string>
      events?: {
        onReady?: (event: PlayerEvent) => void
        onStateChange?: (event: StateChangeEvent) => void
        onError?: (event: ErrorEvent) => void
        onAutoplayBlocked?: (event: PlayerEvent) => void
      }
    }

    interface Player {
      destroy(): void
      getPlayerState(): number
      getCurrentTime(): number
      getDuration(): number
      getVolume(): number
      getVideoData(): { video_id?: string }
      cueVideoById(video: string | { videoId: string; startSeconds?: number }): void
      loadVideoById(video: string | { videoId: string; startSeconds?: number }): void
      playVideo(): void
      pauseVideo(): void
      seekTo(seconds: number, allowSeekAhead: boolean): void
      setVolume(volume: number): void
      mute(): void
      unMute(): void
      isMuted(): boolean
    }

    const Player: new (element: HTMLElement, options: PlayerOptions) => Player
  }

  interface Window {
    YT?: typeof YT
    onYouTubeIframeAPIReady?: () => void
  }
}
