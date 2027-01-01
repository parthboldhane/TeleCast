import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, CameraOff, LoaderCircle, Mic, MicOff } from 'lucide-react'
import type { CallSignalMessage, ParticipantMediaState, RoomSnapshot } from '../types/rooms'

type IceServerConfig = { urls: string[]; username?: string; credential?: string }
type PeerEntry = {
  pc: RTCPeerConnection
  remoteId: string
  polite: boolean
  makingOffer: boolean
  ignoreOffer: boolean
  pendingCandidates: RTCIceCandidateInit[]
}
type MediaKind = 'microphone' | 'camera'
type VoiceVideoCallProps = {
  room: RoomSnapshot
  participantId: string
  signals: CallSignalMessage[]
  getIceServers: () => Promise<IceServerConfig[]>
  sendSignal: (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit) => Promise<boolean>
  updateMediaState: (mediaState: ParticipantMediaState) => Promise<boolean>
  controlsTarget?: HTMLElement | null
  miniTilesTarget?: HTMLElement | null
}

function getDeviceError(error: unknown, kind: MediaKind): string {
  const mediaName = kind === 'microphone' ? 'microphone' : 'camera'
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return `Permission to use your ${mediaName} was denied. Allow it in your browser settings and try again.`
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return `No ${mediaName} was found on this device.`
  if (name === 'NotReadableError' || name === 'TrackStartError') return `Your ${mediaName} is busy in another app or could not be started.`
  return `Could not start your ${mediaName}. Check the device and try again.`
}

function CallTile({ nickname, stream, isLocal, cameraOn, microphoneOn, connected }: {
  nickname: string
  stream: MediaStream | null
  isLocal: boolean
  cameraOn: boolean
  microphoneOn: boolean
  connected: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    if (!videoRef.current) return
    videoRef.current.srcObject = stream
    if (stream) void videoRef.current.play().catch(() => undefined)
  }, [stream])
  return <article className={`call-tile${cameraOn ? ' camera-on' : ''}`}>
    <div className="call-video-wrap">
      <video ref={videoRef} className={`call-video${cameraOn ? '' : ' is-camera-off'}`} autoPlay playsInline muted={isLocal} aria-label={`${nickname} ${isLocal ? 'self preview' : 'camera'}`} />
      {!cameraOn && <div className="call-camera-off"><span className="call-avatar">{nickname.charAt(0).toUpperCase()}</span><span>Camera off</span></div>}
      {!isLocal && !connected && <div className="call-connection-state">Reconnecting…</div>}
    </div>
    <div className="call-tile-footer">
      <strong>{nickname}{isLocal ? ' (you)' : ''}</strong>
      <span className={`call-status-icon${microphoneOn ? ' is-on' : ''}`} title={microphoneOn ? 'Microphone on' : 'Microphone off'} aria-label={microphoneOn ? 'Microphone on' : 'Microphone off'}>{microphoneOn ? <Mic size={13} /> : <MicOff size={13} />}</span>
      <span className={`call-status-icon${cameraOn ? ' is-on' : ''}`} title={cameraOn ? 'Camera on' : 'Camera off'} aria-label={cameraOn ? 'Camera on' : 'Camera off'}>{cameraOn ? <Camera size={13} /> : <CameraOff size={13} />}</span>
    </div>
  </article>
}

export function VoiceVideoCall({ room, participantId, signals, getIceServers, sendSignal, updateMediaState, controlsTarget, miniTilesTarget }: VoiceVideoCallProps) {
  const [microphoneOn, setMicrophoneOn] = useState(false)
  const [cameraOn, setCameraOn] = useState(false)
  const [busy, setBusy] = useState<MediaKind | null>(null)
  const [error, setError] = useState('')
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({})
  const roomRef = useRef(room)
  roomRef.current = room
  const localStreamRef = useRef<MediaStream | null>(null)
  const localTracksRef = useRef<{ microphone: MediaStreamTrack | null; camera: MediaStreamTrack | null }>({ microphone: null, camera: null })
  const mediaStateRef = useRef<ParticipantMediaState>({ microphone: false, camera: false })
  const peersRef = useRef(new Map<string, PeerEntry>())
  const pendingPeersRef = useRef(new Map<string, Promise<PeerEntry>>())
  const ensurePeerRef = useRef<((remoteId: string) => Promise<PeerEntry>) | null>(null)
  const retryTimersRef = useRef(new Map<string, number>())
  const retryCountsRef = useRef(new Map<string, number>())
  const processedSignalsRef = useRef(new Set<string>())
  const iceServersRef = useRef<IceServerConfig[] | null>(null)
  const iceServersPromiseRef = useRef<Promise<IceServerConfig[]> | null>(null)
  const sendSignalRef = useRef(sendSignal)
  const getIceServersRef = useRef(getIceServers)
  const updateMediaStateRef = useRef(updateMediaState)
  sendSignalRef.current = sendSignal
  getIceServersRef.current = getIceServers
  updateMediaStateRef.current = updateMediaState

  const ensureIceServers = useCallback(async () => {
    if (iceServersRef.current) return iceServersRef.current
    if (!iceServersPromiseRef.current) {
      iceServersPromiseRef.current = getIceServersRef.current().then((servers) => {
        iceServersRef.current = servers
        return servers
      }).finally(() => { iceServersPromiseRef.current = null })
    }
    return iceServersPromiseRef.current
  }, [])

  const syncTrack = useCallback(async (entry: PeerEntry, kind: 'audio' | 'video', track: MediaStreamTrack | null) => {
    if (entry.pc.signalingState === 'closed') return
    const transceiver = entry.pc.getTransceivers().find((item) => item.receiver.track.kind === kind)
    if (transceiver) {
      if (transceiver.direction === 'recvonly' || transceiver.direction === 'inactive') transceiver.direction = 'sendrecv'
      await transceiver.sender.replaceTrack(track)
    } else if (track) {
      if (!localStreamRef.current) localStreamRef.current = new MediaStream()
      if (!localStreamRef.current.getTracks().some((current) => current.id === track.id)) localStreamRef.current.addTrack(track)
      entry.pc.addTrack(track, localStreamRef.current)
    }
  }, [])

  const syncAllTracks = useCallback(async (entry: PeerEntry) => {
    await syncTrack(entry, 'audio', localTracksRef.current.microphone)
    await syncTrack(entry, 'video', localTracksRef.current.camera)
  }, [syncTrack])

  const ensurePeer = useCallback(async (remoteId: string): Promise<PeerEntry> => {
    const existing = peersRef.current.get(remoteId)
    if (existing && existing.pc.signalingState !== 'closed') return existing
    const pending = pendingPeersRef.current.get(remoteId)
    if (pending) return pending
    const create = async () => {
      const iceServers = await ensureIceServers()
      const current = peersRef.current.get(remoteId)
      if (current && current.pc.signalingState !== 'closed') return current
      const pc = new RTCPeerConnection({ iceServers })
      const entry: PeerEntry = {
      pc,
      remoteId,
      polite: participantId.localeCompare(remoteId) > 0,
      makingOffer: false,
      ignoreOffer: false,
      pendingCandidates: [],
      }
      peersRef.current.set(remoteId, entry)
      pc.onicecandidate = (event) => {
      if (event.candidate) void sendSignalRef.current(remoteId, event.candidate.toJSON())
      }
      pc.ontrack = (event) => {
      const stream = event.streams[0] ?? new MediaStream([event.track])
      setRemoteStreams((current) => ({ ...current, [remoteId]: stream }))
      event.track.onended = () => setRemoteStreams((current) => {
        const updatedStream = current[remoteId]
        if (!updatedStream || updatedStream.getTracks().every((track) => track.readyState === 'ended')) {
          const next = { ...current }
          delete next[remoteId]
          return next
        }
        return { ...current }
      })
      }
      pc.onnegotiationneeded = async () => {
      if (peersRef.current.get(remoteId) !== entry || pc.signalingState === 'closed') return
      try {
        entry.makingOffer = true
        await pc.setLocalDescription()
        if (pc.localDescription) await sendSignalRef.current(remoteId, pc.localDescription.toJSON())
      } catch {
        setError('The call connection could not be negotiated. Try turning your device off and on.')
      } finally {
        entry.makingOffer = false
      }
      }
      pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        retryCountsRef.current.delete(remoteId)
        setError('')
      }
      if (pc.connectionState === 'failed' && peersRef.current.get(remoteId) === entry) {
        pc.close()
        peersRef.current.delete(remoteId)
        setRemoteStreams((current) => {
          const next = { ...current }
          delete next[remoteId]
          return next
        })
        setError('The call connection dropped. Reconnecting…')
        const retryCount = retryCountsRef.current.get(remoteId) ?? 0
        if (retryCount < 5 && !retryTimersRef.current.has(remoteId)) {
          retryCountsRef.current.set(remoteId, retryCount + 1)
          const timer = window.setTimeout(() => {
            retryTimersRef.current.delete(remoteId)
            const remote = roomRef.current.participants.find((participant) => participant.id === remoteId)
            const hasMedia = Boolean(localTracksRef.current.microphone || localTracksRef.current.camera || remote?.mediaState.microphone || remote?.mediaState.camera)
            if (remote?.connected && hasMedia && ensurePeerRef.current) {
              void ensurePeerRef.current(remoteId).then((nextEntry) => syncAllTracks(nextEntry)).catch(() => setError('Call reconnection failed. Turn a device off and on to retry.'))
            }
          }, Math.min(4_000, 600 * (retryCount + 1)))
          retryTimersRef.current.set(remoteId, timer)
        }
      }
      }
      await syncAllTracks(entry)
      return entry
    }
    const promise = create()
    pendingPeersRef.current.set(remoteId, promise)
    try {
      return await promise
    } finally {
      if (pendingPeersRef.current.get(remoteId) === promise) pendingPeersRef.current.delete(remoteId)
    }
  }, [ensureIceServers, participantId, syncAllTracks])
  ensurePeerRef.current = ensurePeer

  const applySignal = useCallback(async (message: CallSignalMessage) => {
    if (message.roomId !== room.id || message.fromParticipantId === participantId || processedSignalsRef.current.has(message.signalId)) return
    processedSignalsRef.current.add(message.signalId)
    if (processedSignalsRef.current.size > 400) processedSignalsRef.current.clear()
    try {
      const entry = await ensurePeer(message.fromParticipantId)
      const { pc } = entry
      const signal = message.signal
      if ('type' in signal && (signal.type === 'offer' || signal.type === 'answer')) {
        const offerCollision = signal.type === 'offer' && (entry.makingOffer || pc.signalingState !== 'stable')
        entry.ignoreOffer = !entry.polite && offerCollision
        if (entry.ignoreOffer) return
        await pc.setRemoteDescription(new RTCSessionDescription(signal))
        for (const candidate of entry.pendingCandidates.splice(0)) await pc.addIceCandidate(new RTCIceCandidate(candidate))
        if (signal.type === 'offer') {
          await pc.setLocalDescription()
          if (pc.localDescription) await sendSignalRef.current(entry.remoteId, pc.localDescription.toJSON())
        }
      } else if ('candidate' in signal && signal.candidate !== undefined) {
        if (entry.ignoreOffer) return
        if (pc.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(signal as RTCIceCandidateInit))
        else entry.pendingCandidates.push(signal as RTCIceCandidateInit)
      }
    } catch {
      setError('A call connection signal could not be applied. Check your network and try again.')
    }
  }, [ensurePeer, participantId, room.id])

  useEffect(() => {
    for (const message of signals) void applySignal(message)
  }, [signals, applySignal])

  useEffect(() => {
    const connectedIds = new Set(room.participants.filter((participant) => participant.connected && participant.id !== participantId).map((participant) => participant.id))
    for (const [remoteId, entry] of peersRef.current) {
      if (connectedIds.has(remoteId)) continue
      entry.pc.close()
      peersRef.current.delete(remoteId)
      const retryTimer = retryTimersRef.current.get(remoteId)
      if (retryTimer !== undefined) window.clearTimeout(retryTimer)
      retryTimersRef.current.delete(remoteId)
      retryCountsRef.current.delete(remoteId)
      setRemoteStreams((current) => {
        const next = { ...current }
        delete next[remoteId]
        return next
      })
    }
    const own = room.participants.find((participant) => participant.id === participantId)
    if (own?.connected && (own.mediaState.microphone !== mediaStateRef.current.microphone || own.mediaState.camera !== mediaStateRef.current.camera)) {
      void updateMediaStateRef.current(mediaStateRef.current)
    }
    if (localTracksRef.current.microphone || localTracksRef.current.camera) {
      for (const remoteId of connectedIds) {
        void ensurePeer(remoteId).then((entry) => syncAllTracks(entry)).catch(() => setError('Could not reconnect your call. Try again.'))
      }
    }
  }, [room.participants, participantId, ensurePeer, syncAllTracks])

  const publishMediaState = useCallback((microphone: boolean, camera: boolean) => {
    mediaStateRef.current = { microphone, camera }
    void updateMediaStateRef.current(mediaStateRef.current).then((ok) => {
      if (!ok) setError('Your device is active, but the room could not update call status. Reconnect to sync it.')
    })
  }, [])

  const toggleMedia = useCallback(async (kind: MediaKind) => {
    if (busy) return
    const currentlyOn = mediaStateRef.current[kind]
    setError('')
    if (!currentlyOn) {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera and microphone are unavailable in this browser. Try a secure desktop browser.')
        return
      }
      setBusy(kind)
      try {
        const stream = await navigator.mediaDevices.getUserMedia(kind === 'microphone'
          ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }
          : { audio: false, video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 24, max: 30 } } })
        const track = kind === 'microphone' ? stream.getAudioTracks()[0] : stream.getVideoTracks()[0]
        if (!track) {
          stream.getTracks().forEach((item) => item.stop())
          throw new DOMException('No matching device track was returned.', 'NotFoundError')
        }
        track.enabled = true
        localTracksRef.current[kind] = track
        if (!localStreamRef.current) localStreamRef.current = new MediaStream()
        localStreamRef.current.addTrack(track)
        track.onended = () => {
          if (localTracksRef.current[kind] !== track) return
          localTracksRef.current[kind] = null
          localStreamRef.current?.removeTrack(track)
          const nextMicrophone = kind === 'microphone' ? false : mediaStateRef.current.microphone
          const nextCamera = kind === 'camera' ? false : mediaStateRef.current.camera
          if (kind === 'microphone') setMicrophoneOn(false)
          else setCameraOn(false)
          for (const entry of peersRef.current.values()) void syncTrack(entry, kind === 'microphone' ? 'audio' : 'video', null).catch(() => undefined)
          publishMediaState(nextMicrophone, nextCamera)
          setError(`Your ${kind === 'microphone' ? 'microphone' : 'camera'} stopped. Turn it on again to rejoin the call.`)
        }
        const nextMicrophone = kind === 'microphone' ? true : mediaStateRef.current.microphone
        const nextCamera = kind === 'camera' ? true : mediaStateRef.current.camera
        if (kind === 'microphone') setMicrophoneOn(true)
        else setCameraOn(true)
        const remotes = room.participants.filter((participant) => participant.id !== participantId && participant.connected)
        await Promise.all(remotes.map(async (participant) => {
          const entry = await ensurePeer(participant.id)
          await syncAllTracks(entry)
        }))
        publishMediaState(nextMicrophone, nextCamera)
      } catch (requestError) {
        const failedTrack = localTracksRef.current[kind]
        if (failedTrack) {
          failedTrack.onended = null
          failedTrack.stop()
          localTracksRef.current[kind] = null
          localStreamRef.current?.removeTrack(failedTrack)
          if (kind === 'microphone') setMicrophoneOn(false)
          else setCameraOn(false)
        }
        setError(getDeviceError(requestError, kind))
      } finally {
        setBusy(null)
      }
      return
    }

    const track = localTracksRef.current[kind]
    localTracksRef.current[kind] = null
    if (track) track.onended = null
    if (track) localStreamRef.current?.removeTrack(track)
    track?.stop()
    if (kind === 'microphone') setMicrophoneOn(false)
    else setCameraOn(false)
    const nextMicrophone = kind === 'microphone' ? false : mediaStateRef.current.microphone
    const nextCamera = kind === 'camera' ? false : mediaStateRef.current.camera
    await Promise.all([...peersRef.current.values()].map((entry) => syncTrack(entry, kind === 'microphone' ? 'audio' : 'video', null).catch(() => undefined)))
    publishMediaState(nextMicrophone, nextCamera)
  }, [busy, ensurePeer, participantId, publishMediaState, room.participants, syncAllTracks, syncTrack])

  useEffect(() => () => {
    for (const entry of peersRef.current.values()) entry.pc.close()
    peersRef.current.clear()
    for (const timer of retryTimersRef.current.values()) window.clearTimeout(timer)
    retryTimersRef.current.clear()
    if (localTracksRef.current.microphone) localTracksRef.current.microphone.onended = null
    if (localTracksRef.current.camera) localTracksRef.current.camera.onended = null
    localTracksRef.current.microphone?.stop()
    localTracksRef.current.camera?.stop()
    void updateMediaStateRef.current({ microphone: false, camera: false })
  }, [])

  useEffect(() => {
    const onMiniToggle = (event: Event) => { const kind = (event as CustomEvent<MediaKind>).detail; if (kind === 'microphone' || kind === 'camera') void toggleMedia(kind) }
    window.addEventListener('telecast-mini-media', onMiniToggle)
    return () => window.removeEventListener('telecast-mini-media', onMiniToggle)
  }, [toggleMedia])

  const others = room.participants.filter((participant) => participant.id !== participantId)
  const own = room.participants.find((participant) => participant.id === participantId)
  const tiles = <div className={`call-tile-grid${others.length >= 2 ? ' has-many-participants' : ''}`}><CallTile nickname={own?.nickname ?? 'You'} stream={localStreamRef.current} isLocal cameraOn={cameraOn} microphoneOn={microphoneOn} connected />{others.map((participant) => <CallTile key={participant.id} nickname={participant.nickname} stream={remoteStreams[participant.id] ?? null} isLocal={false} cameraOn={participant.mediaState.camera} microphoneOn={participant.mediaState.microphone} connected={participant.connected} />)}{others.length === 0 && <div className="call-empty-tile">{room.capacity === 2 ? 'A friend’s audio and video will appear here when they join.' : 'Other participants’ audio and video will appear here when they join.'}</div>}</div>

  return <section className="voice-call-panel" aria-labelledby="voice-call-title">
    <div className="voice-call-heading"><div><span className="panel-kicker">OPTIONAL CALL</span><h2 id="voice-call-title">Voice &amp; camera</h2></div><span className="voice-call-encryption">Peer to peer</span></div>
    {tiles}
    {miniTilesTarget && createPortal(tiles, miniTilesTarget)}
    {(() => { const controls = <div className="call-controls">
      <button type="button" className={`call-control-button${microphoneOn ? ' is-active' : ''}`} onClick={() => void toggleMedia('microphone')} disabled={busy !== null} aria-pressed={microphoneOn} title={microphoneOn ? 'Turn microphone off' : 'Turn microphone on'}>
        {busy === 'microphone' ? <LoaderCircle size={17} className="spin" /> : microphoneOn ? <Mic size={17} /> : <MicOff size={17} />}{microphoneOn ? 'Turn mic off' : 'Turn mic on'}
      </button>
      <button type="button" className={`call-control-button${cameraOn ? ' is-active' : ''}`} onClick={() => void toggleMedia('camera')} disabled={busy !== null} aria-pressed={cameraOn} title={cameraOn ? 'Turn camera off' : 'Turn camera on'}>
        {busy === 'camera' ? <LoaderCircle size={17} className="spin" /> : cameraOn ? <Camera size={17} /> : <CameraOff size={17} />}{cameraOn ? 'Turn camera off' : 'Turn camera on'}
      </button>
    </div>; return controlsTarget ? createPortal(controls, controlsTarget) : controls })()}
    {error && <p className="call-error" role="alert">{error}</p>}
    <p className="call-privacy-note">Your mic and camera stay off until you turn them on. Camera preview is muted.</p>
  </section>
}
