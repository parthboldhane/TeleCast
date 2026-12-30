import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, LoaderCircle, Pause, Play, Volume2 } from 'lucide-react'
import { loadYouTubeIframeApi } from '../utils/youtubeApi'
import type { PlaybackState } from '../types/rooms'

type PlaybackAction = 'play' | 'pause' | 'seek'
type ActionResult = { ok: true } | { ok: false; message: string }
type YouTubePlayerProps = {
  playback: PlaybackState
  onLoadVideo: (url: string) => Promise<ActionResult>
  onCommand: (action: PlaybackAction, position?: number) => Promise<ActionResult>
}

type TimeSample = { time: number; playing: boolean; at: number; videoId: string }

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

export function YouTubePlayer({ playback, onLoadVideo, onCommand }: YouTubePlayerProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<YT.Player | null>(null)
  const readyRef = useRef(false)
  const playbackRef = useRef(playback)
  const loadVideoRef = useRef(onLoadVideo)
  const commandRef = useRef(onCommand)
  const expectedStateRef = useRef<number | null>(null)
  const lastAppliedKeyRef = useRef('')
  const pendingRemoteSeekRef = useRef<number | null>(null)
  const suppressSeekUntilRef = useRef(0)
  const sampleRef = useRef<TimeSample | null>(null)
  const seekingRef = useRef(false)
  const [playerReady, setPlayerReady] = useState(false)
  const [playerError, setPlayerError] = useState('')
  const [videoError, setVideoError] = useState('')
  const [autoplayBlocked, setAutoplayBlocked] = useState(false)
  const [videoUrl, setVideoUrl] = useState('')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [seekValue, setSeekValue] = useState(0)
  const [isSeeking, setIsSeeking] = useState(false)

  playbackRef.current = playback
  loadVideoRef.current = onLoadVideo
  commandRef.current = onCommand

  const sendCommand = useCallback((action: PlaybackAction, position?: number) => {
    void commandRef.current(action, position).then((result) => {
      if (!result.ok) setVideoError(result.message)
    })
  }, [])

  useEffect(() => {
    let active = true
    void loadYouTubeIframeApi().then((youtube) => {
      if (!active || !mountRef.current) return
      playerRef.current = new youtube.Player(mountRef.current, {
        width: '100%',
        height: '100%',
        playerVars: {
          controls: 1,
          enablejsapi: 1,
          origin: window.location.origin,
          playsinline: 1,
          rel: 0,
        },
        events: {
          onReady: () => {
            readyRef.current = true
            setPlayerReady(true)
          },
          onStateChange: (event) => {
            const expectedState = expectedStateRef.current
            if (expectedState !== null) {
              if (event.data === expectedState) {
                expectedStateRef.current = null
                if (event.data === youtube.PlayerState.PLAYING) setAutoplayBlocked(false)
                return
              }
              if (expectedState === youtube.PlayerState.PLAYING && (event.data === youtube.PlayerState.UNSTARTED || event.data === youtube.PlayerState.BUFFERING || event.data === youtube.PlayerState.CUED)) return
              if (expectedState === youtube.PlayerState.PAUSED && event.data === youtube.PlayerState.BUFFERING) return
              expectedStateRef.current = null
            }

            const sharedState = playbackRef.current
            const time = Math.max(0, event.target.getCurrentTime())
            if (event.data === youtube.PlayerState.PLAYING) {
              setAutoplayBlocked(false)
              if (!sharedState.playing) sendCommand('play', time)
            } else if (event.data === youtube.PlayerState.PAUSED) {
              if (sharedState.playing) sendCommand('pause', time)
            } else if (event.data === youtube.PlayerState.ENDED && sharedState.playing) {
              sendCommand('pause', event.target.getDuration())
            }
          },
          onError: (event) => setVideoError(errorMessage(event.data)),
          onAutoplayBlocked: () => setAutoplayBlocked(true),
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
  }, [sendCommand])

  const applySharedState = useCallback((state: PlaybackState) => {
    const player = playerRef.current
    if (!player || !readyRef.current || !state.videoId) return
    const key = `${state.version}:${state.updatedAt}`
    if (lastAppliedKeyRef.current === key) return
    lastAppliedKeyRef.current = key

    const targetTime = state.playing ? state.position + Math.max(0, Date.now() - state.updatedAt) / 1000 : state.position
    const currentVideoId = player.getVideoData()?.video_id ?? ''
    if (currentVideoId !== state.videoId) {
      expectedStateRef.current = state.playing ? YT.PlayerState.PLAYING : YT.PlayerState.CUED
      if (state.playing) player.loadVideoById({ videoId: state.videoId, startSeconds: targetTime })
      else player.cueVideoById({ videoId: state.videoId, startSeconds: targetTime })
      return
    }

    const playerState = player.getPlayerState()
    const actualTime = player.getCurrentTime()
    if (Math.abs(actualTime - targetTime) > 1.5) {
      pendingRemoteSeekRef.current = targetTime
      suppressSeekUntilRef.current = Date.now() + 2_500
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
      if (!seekingRef.current) setSeekValue(time)

      const previous = sampleRef.current
      if (previous && previous.videoId === state.videoId && now >= suppressSeekUntilRef.current) {
        const naturalTime = previous.time + (previous.playing ? (now - previous.at) / 1000 : 0)
        const pendingRemoteSeek = pendingRemoteSeekRef.current
        if (pendingRemoteSeek !== null && Math.abs(time - pendingRemoteSeek) <= 1.8) {
          pendingRemoteSeekRef.current = null
        } else if (Math.abs(time - naturalTime) > 1.5 && (playing || playerState === YT.PlayerState.PAUSED)) {
          pendingRemoteSeekRef.current = null
          sendCommand('seek', time)
        }
      }
      sampleRef.current = { time, playing, at: now, videoId: state.videoId }

      if (state.playing && playing) {
        const targetTime = state.position + Math.max(0, now - state.updatedAt) / 1000
        if (Math.abs(time - targetTime) > 1.5) {
          pendingRemoteSeekRef.current = targetTime
          suppressSeekUntilRef.current = now + 2_500
          player.seekTo(targetTime, true)
        }
      }
    }, 500)
    return () => window.clearInterval(timer)
  }, [playerReady, sendCommand])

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

  function handleSeekChange(value: number) {
    seekingRef.current = true
    setIsSeeking(true)
    setSeekValue(value)
  }

  function commitSeek(value: number) {
    seekingRef.current = false
    setIsSeeking(false)
    sendCommand('seek', value)
  }

  function seekBy(offset: number) {
    const upperLimit = duration > 0 ? duration : Math.max(currentTime + Math.abs(offset), 0)
    const nextPosition = Math.min(upperLimit, Math.max(0, currentTime + offset))
    sendCommand('seek', nextPosition)
  }

  function clickToSync() {
    const player = playerRef.current
    if (!player) return
    expectedStateRef.current = YT.PlayerState.PLAYING
    setAutoplayBlocked(false)
    player.playVideo()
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
      {playerError && <p className="youtube-error" role="alert">{playerError}</p>}
      {videoError && <p className="youtube-error" role="alert">{videoError}</p>}

      <div className="youtube-player-wrap">
        <div className="youtube-player-mount" ref={mountRef} />
        {!playerReady && !playerError && <div className="youtube-player-loading"><LoaderCircle size={21} className="spin" /> Loading YouTube player…</div>}
        {playerReady && !playback.videoId && <div className="youtube-player-empty"><Volume2 size={21} /><span>Paste a YouTube link to start your shared watch.</span></div>}
        {autoplayBlocked && playback.playing && <div className="autoplay-overlay"><p>Your browser blocked automatic playback.</p><button className="primary-button" type="button" onClick={clickToSync}>Click to sync<Play size={16} /></button></div>}
      </div>

      <div className="playback-controls">
        <button className="skip-button" type="button" disabled={controlsDisabled} onClick={() => seekBy(-10)} aria-label="Seek back 10 seconds"><ArrowDown size={16} /><span>10</span></button>
        <button className="play-toggle" type="button" disabled={controlsDisabled} onClick={() => sendCommand(playback.playing ? 'pause' : 'play', currentTime)} aria-label={playback.playing ? 'Pause for everyone' : 'Play for everyone'}>
          {playback.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </button>
        <button className="skip-button" type="button" disabled={controlsDisabled} onClick={() => seekBy(10)} aria-label="Seek forward 10 seconds"><ArrowUp size={16} /><span>10</span></button>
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
          onChange={(event) => handleSeekChange(Number(event.target.value))}
          onPointerUp={(event) => commitSeek(Number(event.currentTarget.value))}
          onKeyUp={(event) => commitSeek(Number(event.currentTarget.value))}
        />
      </div>
      <p className="volume-note">Playback is shared. Volume and mute stay on your device.</p>
    </section>
  )
}
