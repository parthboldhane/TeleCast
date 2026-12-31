import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Maximize2, Minimize2, Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { loadYouTubeIframeApi } from '../utils/youtubeApi'
import { estimateServerClockOffset, getPlaybackTargetPosition } from '../utils/playbackMath'
import type { ChatMessage, PlaybackState } from '../types/rooms'
import { MessagePopups } from './MessagePopups'
import { Skeleton } from './Skeleton'

type PlaybackAction = 'play' | 'pause' | 'seek'
type ActionResult = { ok: true } | { ok: false; message: string }
type YouTubePlayerProps = {
  playback: PlaybackState
  onLoadVideo: (url: string) => Promise<ActionResult>
  onCommand: (action: PlaybackAction, position?: number) => Promise<ActionResult>
  onEnded?: (videoId: string, version: number) => void
  onBufferingChange?: (buffering: boolean) => void
  messagePopups?: ChatMessage[]
}

type PendingSeek = { target: number; requestedAt: number }

function formatTime(seconds: number) {
  const safeSeconds = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  return `${Math.floor(safeSeconds / 60)}:${String(safeSeconds % 60).padStart(2, '0')}`
}

function errorMessage(code: number) {
  if (code === 2) return 'YouTube rejected this video URL. Check the link and try again.'
  if (code === 5) return 'YouTube could not play this video in the embedded player.'
  if (code === 100) return 'This video is unavailable, private, or has been removed.'
  if (code === 101 || code === 150) return 'The video owner has disabled playback on other websites.'
  if (code === 153) return 'YouTube could not verify this embed request. Open TeleCast from a normal browser tab.'
  return 'YouTube could not load this video. Try another video.'
}

export function YouTubePlayer({ playback, onLoadVideo, onCommand, onEnded, onBufferingChange, messagePopups = [] }: YouTubePlayerProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YT.Player | null>(null)
  const readyRef = useRef(false)
  const playbackRef = useRef(playback)
  const loadVideoRef = useRef(onLoadVideo)
  const commandRef = useRef(onCommand)
  const endedRef = useRef(onEnded)
  const bufferingRef = useRef(onBufferingChange)
  const expectedStateRef = useRef<number | null>(null)
  const remoteSeekPendingUntilRef = useRef(0)
  const lastAppliedKeyRef = useRef('')
  const cuedPositionRef = useRef<number | null>(null)
  const seekingRef = useRef(false)
  const seekDirtyRef = useRef(false)
  const pendingSeekRef = useRef<PendingSeek | null>(null)
  const seekRequestPendingRef = useRef(false)
  const serverClockOffsetRef = useRef(0)
  const lastServerSampleRef = useRef<number | null>(null)
  const [playerReady, setPlayerReady] = useState(false)
  const [playerError, setPlayerError] = useState('')
  const [videoError, setVideoError] = useState('')
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [videoUrl, setVideoUrl] = useState('')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [seekValue, setSeekValue] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)
  const [volume, setVolume] = useState(70)
  const [muted, setMuted] = useState(false)
  const [playerAttempt, setPlayerAttempt] = useState(0)
  const [fullscreen, setFullscreen] = useState(false)
  const autoplayBlockedRef = useRef(false)

  playbackRef.current = playback
  loadVideoRef.current = onLoadVideo
  commandRef.current = onCommand
  endedRef.current = onEnded
  bufferingRef.current = onBufferingChange

  useEffect(() => {
    if (!Number.isFinite(playback.serverNow) || lastServerSampleRef.current === playback.serverNow) return
    lastServerSampleRef.current = playback.serverNow
    serverClockOffsetRef.current = estimateServerClockOffset(playback.serverNow, Date.now())
  }, [playback.serverNow])

  const sendCommand = useCallback(async (action: PlaybackAction, position?: number) => {
    const result = await commandRef.current(action, position)
    if (!result.ok) setVideoError(result.message)
    return result.ok
  }, [])

  useEffect(() => {
    let active = true
    void loadYouTubeIframeApi().then((youtube) => {
      if (!active || !mountRef.current) return
      playerRef.current = new youtube.Player(mountRef.current, {
        width: '100%',
        height: '100%',
        playerVars: {
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          origin: window.location.origin,
          playsinline: 1,
          rel: 0,
        },
        events: {
          onReady: (event) => {
            readyRef.current = true
            setPlayerReady(true)
            setVolume(event.target.getVolume())
            setMuted(event.target.isMuted())
          },
          onStateChange: (event) => {
            if (event.data === youtube.PlayerState.BUFFERING) { bufferingRef.current?.(true); return }
            bufferingRef.current?.(false)
            if (event.data === youtube.PlayerState.PAUSED && Date.now() <= remoteSeekPendingUntilRef.current) {
              remoteSeekPendingUntilRef.current = 0
              if (playbackRef.current.playing) {
                expectedStateRef.current = youtube.PlayerState.PLAYING
                event.target.playVideo()
              }
              return
            }
            if (event.data === youtube.PlayerState.PLAYING) remoteSeekPendingUntilRef.current = 0
            const expectedState = expectedStateRef.current
            if (expectedState !== null) {
              if (event.data === expectedState) {
                expectedStateRef.current = null
                if (event.data === youtube.PlayerState.PLAYING) {
                  autoplayBlockedRef.current = false
                  setAutoplayBlocked(false)
                }
                return
              }
              if (expectedState === youtube.PlayerState.PLAYING && (event.data === youtube.PlayerState.UNSTARTED || event.data === youtube.PlayerState.BUFFERING || event.data === youtube.PlayerState.CUED)) return
              if (expectedState === youtube.PlayerState.PAUSED && event.data === youtube.PlayerState.BUFFERING) return
              expectedStateRef.current = null
            }

            const sharedState = playbackRef.current
            const time = Math.max(0, event.target.getCurrentTime())
            if (event.data === youtube.PlayerState.PLAYING) {
              autoplayBlockedRef.current = false
              setAutoplayBlocked(false)
              if (!sharedState.playing) sendCommand('play', time)
            } else if (event.data === youtube.PlayerState.PAUSED) {
              if (sharedState.playing) sendCommand('pause', time)
            } else if (event.data === youtube.PlayerState.ENDED && sharedState.playing) {
              if (sharedState.videoId) endedRef.current?.(sharedState.videoId, sharedState.version)
              else sendCommand('pause', event.target.getDuration())
            }
          },
          onError: (event) => setVideoError(errorMessage(event.data)),
          onAutoplayBlocked: () => {
            autoplayBlockedRef.current = true
            setAutoplayBlocked(true)
          },
        },
      })
    }).catch((error: unknown) => {
      if (active) setPlayerError(error instanceof Error ? error.message : 'YouTube could not load.')
    })

    return () => {
      active = false
      readyRef.current = false
      playerRef.current?.destroy()
      playerRef.current = null
    }
  }, [playerAttempt, sendCommand])

  const applySharedState = useCallback((state: PlaybackState) => {
    const player = playerRef.current
    if (!player || !readyRef.current || !state.videoId) return
    const key = `${state.version}:${state.updatedAt}`
    if (lastAppliedKeyRef.current === key) return
    lastAppliedKeyRef.current = key

    const targetTime = getPlaybackTargetPosition(state, Date.now(), serverClockOffsetRef.current)
    const currentVideoId = player.getVideoData()?.video_id ?? ''
    if (currentVideoId !== state.videoId) {
      expectedStateRef.current = state.playing ? YT.PlayerState.PLAYING : YT.PlayerState.CUED
      if (state.playing) player.loadVideoById({ videoId: state.videoId, startSeconds: targetTime })
      else player.cueVideoById({ videoId: state.videoId, startSeconds: targetTime })
      cuedPositionRef.current = state.playing ? null : targetTime
      return
    }

    const playerState = player.getPlayerState()
    // seekTo() starts playback on a video that has not started yet, so re-cue it instead.
    if (!state.playing && (playerState === YT.PlayerState.CUED || playerState === YT.PlayerState.UNSTARTED)) {
      if (cuedPositionRef.current !== targetTime) {
        cuedPositionRef.current = targetTime
        expectedStateRef.current = YT.PlayerState.CUED
        player.cueVideoById({ videoId: state.videoId, startSeconds: targetTime })
      }
      return
    }
    cuedPositionRef.current = null
    const actualTime = player.getCurrentTime()
    if (Math.abs(actualTime - targetTime) > 0.5) {
      remoteSeekPendingUntilRef.current = Date.now() + 2_000
      player.seekTo(targetTime, true)
    }
    if (state.playing && playerState !== YT.PlayerState.PLAYING && playerState !== YT.PlayerState.BUFFERING) {
      expectedStateRef.current = YT.PlayerState.PLAYING
      player.playVideo()
    } else if (!state.playing && (playerState === YT.PlayerState.PLAYING || playerState === YT.PlayerState.BUFFERING)) {
      expectedStateRef.current = YT.PlayerState.PAUSED
      player.pauseVideo()
    }
  }, [])

  useEffect(() => {
    applySharedState(playback)
  }, [applySharedState, playback])

  useEffect(() => {
    if (!playerReady) return
    const timer = window.setInterval(() => {
      const player = playerRef.current
      const state = playbackRef.current
      if (!player || !readyRef.current || !state.videoId) return
      const time = Math.max(0, player.getCurrentTime())
      const videoDuration = Math.max(0, player.getDuration())
      const playerState = player.getPlayerState()
      const playing = playerState === YT.PlayerState.PLAYING
      const now = Date.now()
      setCurrentTime(time)
      setDuration(videoDuration)
      const pendingSeek = pendingSeekRef.current
      if (pendingSeek && !seekRequestPendingRef.current) {
        const pendingTarget = getPlaybackTargetPosition(state, now, serverClockOffsetRef.current)
        if (Math.abs(time - pendingTarget) <= 0.8 || now - pendingSeek.requestedAt > 5_000) {
          pendingSeekRef.current = null
          setIsSeeking(false)
        }
      }
      if (!seekingRef.current && !pendingSeekRef.current) setSeekValue(time)

      if (seekRequestPendingRef.current) return
      if (state.playing && playerState === YT.PlayerState.PAUSED && !autoplayBlockedRef.current) {
        expectedStateRef.current = YT.PlayerState.PLAYING
        player.playVideo()
        return
      }
      if (!state.playing && (playing || playerState === YT.PlayerState.BUFFERING)) {
        expectedStateRef.current = YT.PlayerState.PAUSED
        player.pauseVideo()
        return
      }
      const shouldCorrect = (state.playing && playing) || (!state.playing && playerState === YT.PlayerState.PAUSED)
      if (!shouldCorrect) return
      const targetTime = getPlaybackTargetPosition(state, now, serverClockOffsetRef.current)
      if (Math.abs(time - targetTime) > 0.5) {
        remoteSeekPendingUntilRef.current = Date.now() + 2_000
        player.seekTo(targetTime, true)
      }
    }, 500)
    return () => window.clearInterval(timer)
  }, [playerReady])

  useEffect(() => {
    function handleFullscreenChange() {
      setFullscreen(document.fullscreenElement === screenRef.current)
    }
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [])

  useEffect(() => {
    function handleShortcut(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]'))) return

      const key = event.key.toLowerCase()
      if (key === ' ' || key === 'spacebar') event.preventDefault()
      if (event.repeat) return
      if (key === ' ' || key === 'spacebar' || key === 'k') {
        if (!playbackRef.current.videoId) return
        const player = playerRef.current
        void sendCommand(playbackRef.current.playing ? 'pause' : 'play', playbackRef.current.playing ? player?.getCurrentTime() ?? currentTime : undefined)
      } else if (key === 'arrowleft' || key === 'arrowright' || key === 'j' || key === 'l') {
        if (!playbackRef.current.videoId) return
        const player = playerRef.current
        const base = player?.getCurrentTime() ?? currentTime
        const delta = key === 'arrowleft' ? -5 : key === 'arrowright' ? 5 : key === 'j' ? -10 : 10
        const playerDuration = player?.getDuration() ?? duration
        void sendCommand('seek', Math.min(playerDuration || Number.MAX_SAFE_INTEGER, Math.max(0, base + delta)))
      } else if (key === 'f') {
        const screen = screenRef.current
        if (screen) {
          if (document.fullscreenElement === screen) void document.exitFullscreen().catch(() => setVideoError('Fullscreen is not available in this browser.'))
          else void screen.requestFullscreen().catch(() => setVideoError('Fullscreen is not available in this browser.'))
        }
      } else if (key === 'm') {
        const player = playerRef.current
        if (!player) return
        if (muted) player.unMute()
        else player.mute()
        setMuted(!muted)
      } else if (key === 'arrowup' || key === 'arrowdown') {
        const player = playerRef.current
        if (!player) return
        const nextVolume = Math.max(0, Math.min(100, player.getVolume() + (key === 'arrowup' ? 5 : -5)))
        player.setVolume(nextVolume)
        setVolume(nextVolume)
        if (nextVolume > 0 && muted) {
          player.unMute()
          setMuted(false)
        }
      }
    }

    document.addEventListener('keydown', handleShortcut)
    return () => document.removeEventListener('keydown', handleShortcut)
  }, [currentTime, duration, muted, sendCommand])

  async function handleLoadVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setVideoError('')
    const result = await loadVideoRef.current(videoUrl.trim())
    if (!result.ok) {
      setVideoError(result.message)
      return
    }
    setVideoUrl('')
  }

  async function retryLoad() {
    setVideoError('')
    if (videoUrl.trim()) {
      const result = await loadVideoRef.current(videoUrl.trim())
      if (!result.ok) setVideoError(result.message)
      else setVideoUrl('')
      return
    }
    setPlayerError('')
    setPlayerReady(false)
    expectedStateRef.current = null
    lastAppliedKeyRef.current = ''
    setPlayerAttempt((attempt) => attempt + 1)
  }

  function handleSeekChange(value: number) {
    seekingRef.current = true
    seekDirtyRef.current = true
    setIsSeeking(true)
    setSeekValue(value)
  }

  async function commitSeek(value: number) {
    if (!seekDirtyRef.current) return
    seekDirtyRef.current = false
    seekingRef.current = false
    pendingSeekRef.current = { target: value, requestedAt: Date.now() }
    seekRequestPendingRef.current = true
    const accepted = await sendCommand('seek', value)
    seekRequestPendingRef.current = false
    if (!accepted) {
      pendingSeekRef.current = null
      setIsSeeking(false)
    }
  }

  function clickToSync() {
    const player = playerRef.current
    if (!player) return
    expectedStateRef.current = YT.PlayerState.PLAYING
    autoplayBlockedRef.current = false
    setAutoplayBlocked(false)
    player.playVideo()
  }

  function changeVolume(value: number) {
    const player = playerRef.current
    if (!player) return
    setVolume(value)
    player.setVolume(value)
    if (value > 0 && muted) {
      player.unMute()
      setMuted(false)
    }
  }

  function toggleMute() {
    const player = playerRef.current
    if (!player) return
    if (muted) {
      player.unMute()
      setMuted(false)
    } else {
      player.mute()
      setMuted(true)
    }
  }

  async function toggleFullscreen() {
    const screen = screenRef.current
    if (!screen) return
    try {
      if (document.fullscreenElement === screen) await document.exitFullscreen()
      else await screen.requestFullscreen()
    } catch {
      setVideoError('Fullscreen is not available in this browser.')
    }
  }

  const controlsDisabled = !playerReady || !playback.videoId

  return (
    <section className="youtube-panel" aria-labelledby="youtube-title">
      <div className="youtube-panel-heading">
        <div><span className="panel-kicker">ONE SCREEN, TWO COUCHES</span><h2 id="youtube-title">Watch together</h2></div>
        {playback.videoId && <span className="youtube-sync-status"><span className="connection-dot" /> Synced</span>}
      </div>
      <form className="youtube-url-form" onSubmit={handleLoadVideo}>
        <label className="sr-only" htmlFor="youtube-url">YouTube video URL</label>
        <input id="youtube-url" type="url" autoComplete="url" placeholder="Paste a YouTube video link" value={videoUrl} onChange={(event) => setVideoUrl(event.target.value)} />
        <button className="secondary-button" type="submit" disabled={!videoUrl.trim()}>{playback.videoId ? 'Change video' : 'Load video'}</button>
      </form>
      {playerError && <div className="youtube-error" role="alert"><span>{playerError}</span><button type="button" onClick={() => void retryLoad()}>Retry</button></div>}
      {videoError && <div className="youtube-error" role="alert"><span>{videoError}</span><button type="button" onClick={() => void retryLoad()}>Retry</button></div>}

      <div className="youtube-screen" ref={screenRef}>
        <div className="youtube-player-wrap">
          {!playerReady && !playerError && <div className="youtube-player-skeleton" aria-label="Loading YouTube player"><Skeleton className="youtube-skeleton-bar" /><Skeleton className="youtube-skeleton-bar short" /><span>Preparing player…</span></div>}
          <div className="youtube-player-mount" ref={mountRef} />
        </div>

        <div className="playback-controls">
        <button className="play-toggle" type="button" disabled={controlsDisabled} onClick={() => sendCommand(playback.playing ? 'pause' : 'play', playback.playing ? currentTime : undefined)} aria-label={playback.playing ? 'Pause for everyone' : 'Play for everyone'}>
          {playback.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </button>
        <span className="playback-time">{formatTime(isSeeking ? seekValue : currentTime)} <span>/</span> {formatTime(duration)}</span>
        <label className="sr-only" htmlFor="playback-seek">Seek playback</label>
        <input
          id="playback-seek"
          className="playback-seek"
          type="range"
          min={0}
          max={Math.max(duration, 1)}
          step={0.25}
          value={Math.min(isSeeking ? seekValue : currentTime, Math.max(duration, 1))}
          disabled={controlsDisabled || duration <= 0}
          onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
          onChange={(event) => handleSeekChange(Number(event.target.value))}
          onPointerUp={(event) => commitSeek(Number(event.currentTarget.value))}
          onPointerCancel={(event) => commitSeek(Number(event.currentTarget.value))}
          onKeyUp={(event) => commitSeek(Number(event.currentTarget.value))}
          onBlur={(event) => commitSeek(Number(event.currentTarget.value))}
        />
        <div className="volume-control">
          <button className="control-icon" type="button" onClick={toggleMute} disabled={!playerReady} aria-label={muted ? 'Unmute local audio' : 'Mute local audio'}>
            {muted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
          </button>
          <label className="sr-only" htmlFor="local-volume">Local volume</label>
          <input id="local-volume" className="volume-slider" type="range" min={0} max={100} value={volume} disabled={!playerReady} onChange={(event) => changeVolume(Number(event.target.value))} />
        </div>
        <button className="control-icon fullscreen-button" type="button" onClick={() => void toggleFullscreen()} disabled={!playerReady} aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}>
          {fullscreen ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
        </div>
        <MessagePopups messages={messagePopups} />
      </div>
      {!playerReady && !playerError && <p className="youtube-player-loading">Loading the YouTube player…</p>}
      {playerReady && !playback.videoId && <p className="youtube-player-empty"><Volume2 size={16} /> Paste a YouTube link to start your shared watch.</p>}
      {autoplayBlocked && playback.playing && <div className="autoplay-help"><p>Your browser blocked automatic playback.</p><button className="primary-button" type="button" onClick={clickToSync}>Click to sync <Play size={14} /></button></div>}
      <p className="volume-note">Playback is shared. Volume and mute stay on your device.</p>
    </section>
  )
}
