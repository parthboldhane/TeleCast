import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Maximize2, MonitorUp, Square, UsersRound } from 'lucide-react'
import type { ChatMessage, RoomSnapshot, ScreenShareSignalMessage, ScreenShareState } from '../types/rooms'
import type { ReactionEvent } from '../types/rooms'
import { ReactionLayer } from './ReactionLayer'
import { MessagePopups } from './MessagePopups'

type IceServerConfig = { urls: string[]; username?: string; credential?: string }
type StartResult = { ok: true; sharing: ScreenShareState } | { ok: false; message: string }
type ActionResult = { ok: true } | { ok: false; message: string }
type ScreenSharePanelProps = {
  room: RoomSnapshot
  participantId: string
  signals: ScreenShareSignalMessage[]
  reactions: ReactionEvent[]
  onStart: () => Promise<StartResult>
  onStop: () => Promise<ActionResult>
  getIceServers: () => Promise<IceServerConfig[]>
  sendSignal: (targetParticipantId: string, signal: RTCSessionDescriptionInit | RTCIceCandidateInit) => Promise<boolean>
  controlTarget?: HTMLElement | null
  messagePopups?: ChatMessage[]
}

export function ScreenSharePanel({ room, participantId, signals, reactions, onStart, onStop, getIceServers, sendSignal, controlTarget, messagePopups = [] }: ScreenSharePanelProps) {
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const remoteVideoRef = useRef<HTMLVideoElement>(null)
  const fullscreenRef = useRef<HTMLDivElement>(null)
  const localStreamRef = useRef<MediaStream | null>(null)
  const peerConnectionsRef = useRef(new Map<string, RTCPeerConnection>())
  const offeredPeersRef = useRef(new Set<string>())
  const processedSignalsRef = useRef(new Set<string>())
  const pendingCandidatesRef = useRef(new Map<string, RTCIceCandidateInit[]>())
  const iceServersRef = useRef<IceServerConfig[] | null>(null)
  const iceServersPromiseRef = useRef<Promise<IceServerConfig[]> | null>(null)
  const sendSignalRef = useRef(sendSignal)
  const stopRef = useRef(onStop)
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [remotePlayBlocked, setRemotePlayBlocked] = useState(false)
  const [peerRevision, setPeerRevision] = useState(0)
  const sharing = room.screenShare
  const isSharer = sharing?.sharerId === participantId
  const sharer = sharing ? room.participants.find((participant) => participant.id === sharing.sharerId) : null
  sendSignalRef.current = sendSignal
  stopRef.current = onStop

  const ensureIceServers = useCallback(async () => {
    if (iceServersRef.current) return iceServersRef.current
    if (!iceServersPromiseRef.current) {
      iceServersPromiseRef.current = getIceServers().then((servers) => {
        iceServersRef.current = servers
        return servers
      }).finally(() => { iceServersPromiseRef.current = null })
    }
    return iceServersPromiseRef.current
  }, [getIceServers])

  const createPeer = useCallback((remoteParticipantId: string, iceServers: IceServerConfig[]) => {
    const existing = peerConnectionsRef.current.get(remoteParticipantId)
    if (existing) {
      const stream = localStreamRef.current
      if (stream && sharing?.sharerId === participantId) {
        for (const track of stream.getTracks()) {
          if (!existing.getSenders().some((sender) => sender.track?.id === track.id)) existing.addTrack(track, stream)
        }
      }
      return existing
    }
    const peer = new RTCPeerConnection({ iceServers })
    peerConnectionsRef.current.set(remoteParticipantId, peer)
    const localStreamNow = localStreamRef.current
    if (localStreamNow && sharing?.sharerId === participantId) {
      for (const track of localStreamNow.getTracks()) peer.addTrack(track, localStreamNow)
    }
    peer.onicecandidate = (event) => {
      if (event.candidate) void sendSignalRef.current(remoteParticipantId, event.candidate.toJSON())
    }
    peer.ontrack = (event) => {
      const stream = event.streams[0]
      if (!stream) return
      setRemoteStream(stream)
      setRemotePlayBlocked(false)
    }
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'connected') setError('')
      else if (peer.connectionState === 'failed' && peerConnectionsRef.current.get(remoteParticipantId) === peer) {
        peerConnectionsRef.current.delete(remoteParticipantId)
        offeredPeersRef.current.delete(remoteParticipantId)
        peer.close()
        setError('Screen-share connection dropped. Reconnecting…')
        setPeerRevision((revision) => revision + 1)
      }
    }
    return peer
  }, [participantId, sharing?.sharerId])

  const offerToPeer = useCallback(async (remoteParticipantId: string, iceServers: IceServerConfig[]) => {
    if (offeredPeersRef.current.has(remoteParticipantId)) return
    offeredPeersRef.current.add(remoteParticipantId)
    const peer = createPeer(remoteParticipantId, iceServers)
    try {
      if (peer.getTransceivers().length === 0) {
        peer.addTransceiver('video', { direction: 'recvonly' })
        peer.addTransceiver('audio', { direction: 'recvonly' })
      }
      const offer = await peer.createOffer()
      await peer.setLocalDescription(offer)
      if (peer.localDescription) await sendSignalRef.current(remoteParticipantId, peer.localDescription.toJSON())
    } catch {
      offeredPeersRef.current.delete(remoteParticipantId)
      setError('Could not establish a screen-share connection. Try again.')
    }
  }, [createPeer])

  useEffect(() => {
    if (!sharing) {
      for (const peer of peerConnectionsRef.current.values()) peer.close()
      peerConnectionsRef.current.clear()
      offeredPeersRef.current.clear()
      pendingCandidatesRef.current.clear()
      iceServersRef.current = null
      const stream = localStreamRef.current
      localStreamRef.current = null
      stream?.getTracks().forEach((track) => { track.onended = null; track.stop() })
      setLocalStream(null)
      setRemoteStream(null)
      setRemotePlayBlocked(false)
      return
    }

    const self = room.participants.find((participant) => participant.id === participantId)
    const connectedIds = new Set(room.participants.filter((participant) => participant.connected).map((participant) => participant.id))
    for (const [remoteParticipantId, peer] of peerConnectionsRef.current) {
      if (connectedIds.has(remoteParticipantId)) continue
      peer.close()
      peerConnectionsRef.current.delete(remoteParticipantId)
      offeredPeersRef.current.delete(remoteParticipantId)
      pendingCandidatesRef.current.delete(remoteParticipantId)
    }
    if (!self?.connected) {
      for (const peer of peerConnectionsRef.current.values()) peer.close()
      peerConnectionsRef.current.clear()
      offeredPeersRef.current.clear()
      pendingCandidatesRef.current.clear()
      return
    }

    let cancelled = false
    void ensureIceServers().then((iceServers) => {
      if (cancelled) return
      if (sharing.sharerId === participantId) {
        if (!localStreamRef.current) return
        for (const participant of room.participants) {
          if (participant.id !== participantId && participant.connected) createPeer(participant.id, iceServers)
        }
      } else if (room.participants.some((participant) => participant.id === sharing.sharerId && participant.connected)) {
        void offerToPeer(sharing.sharerId, iceServers)
      }
    }).catch((requestError: unknown) => {
      if (!cancelled) setError(requestError instanceof Error ? requestError.message : 'Could not prepare the screen-share connection.')
    })
    return () => { cancelled = true }
  }, [sharing?.sharerId, sharing?.startedAt, participantId, room.participants, ensureIceServers, createPeer, offerToPeer, peerRevision])

  useEffect(() => {
    if (!sharing) return
    for (const signalMessage of signals) {
      if (signalMessage.roomId !== room.id || processedSignalsRef.current.has(signalMessage.signalId)) continue
      processedSignalsRef.current.add(signalMessage.signalId)
      void (async () => {
        try {
          const iceServers = await ensureIceServers()
          const peer = createPeer(signalMessage.fromParticipantId, iceServers)
          const signal = signalMessage.signal
          if ('type' in signal && (signal.type === 'offer' || signal.type === 'answer')) {
            await peer.setRemoteDescription(new RTCSessionDescription(signal))
            const queuedCandidates = pendingCandidatesRef.current.get(signalMessage.fromParticipantId) ?? []
            pendingCandidatesRef.current.delete(signalMessage.fromParticipantId)
            for (const candidate of queuedCandidates) await peer.addIceCandidate(new RTCIceCandidate(candidate))
            if (signal.type === 'offer') {
              const answer = await peer.createAnswer()
              await peer.setLocalDescription(answer)
              if (peer.localDescription) await sendSignalRef.current(signalMessage.fromParticipantId, peer.localDescription.toJSON())
            }
          } else if ('candidate' in signal && signal.candidate !== undefined) {
            if (peer.remoteDescription) await peer.addIceCandidate(new RTCIceCandidate(signal as RTCIceCandidateInit))
            else pendingCandidatesRef.current.set(signalMessage.fromParticipantId, [
              ...(pendingCandidatesRef.current.get(signalMessage.fromParticipantId) ?? []), signal as RTCIceCandidateInit,
            ])
          }
        } catch {
          setError('A screen-share connection signal could not be applied.')
        }
      })()
    }
  }, [signals, sharing?.sharerId, room.id, ensureIceServers, createPeer])

  useEffect(() => {
    if (localVideoRef.current) localVideoRef.current.srcObject = localStream
  }, [localStream])

  useEffect(() => {
    if (!remoteVideoRef.current) return
    remoteVideoRef.current.srcObject = remoteStream
    if (remoteStream) void remoteVideoRef.current.play().then(() => setRemotePlayBlocked(false)).catch(() => setRemotePlayBlocked(true))
  }, [remoteStream])

  useEffect(() => {
    function updateFullscreen() { setFullscreen(document.fullscreenElement === fullscreenRef.current) }
    document.addEventListener('fullscreenchange', updateFullscreen)
    return () => document.removeEventListener('fullscreenchange', updateFullscreen)
  }, [])

  useEffect(() => () => {
    for (const peer of peerConnectionsRef.current.values()) peer.close()
    const stream = localStreamRef.current
    if (stream) {
      void stopRef.current()
      stream.getTracks().forEach((track) => track.stop())
    }
  }, [])

  async function startSharing() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError('Screen sharing is not supported by this browser. Try a desktop browser.')
      return
    }
    setBusy(true)
    setError('')
    let stream: MediaStream
    try {
      const captureOptions = { video: { displaySurface: 'browser' }, audio: true, systemAudio: 'include' } as DisplayMediaStreamOptions & { systemAudio: 'include' }
      stream = await navigator.mediaDevices.getDisplayMedia(captureOptions)
    } catch (requestError) {
      const name = requestError instanceof DOMException ? requestError.name : ''
      setError(name === 'NotAllowedError' || name === 'AbortError'
        ? 'Screen sharing was cancelled or permission was denied.'
        : 'Could not capture this screen. Try another tab or window.')
      setBusy(false)
      return
    }

    localStreamRef.current = stream
    const result = await onStart()
    if (!result.ok) {
      localStreamRef.current = null
      stream.getTracks().forEach((track) => track.stop())
      setError(result.message)
      setBusy(false)
      return
    }
    setLocalStream(stream)
    stream.getVideoTracks().forEach((track) => {
      track.onended = () => { void stopSharing() }
    })
    try {
      const iceServers = await ensureIceServers()
      for (const participant of room.participants) {
        if (participant.id !== participantId && participant.connected) createPeer(participant.id, iceServers)
      }
      setBusy(false)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not prepare screen sharing.')
      await onStop()
      setBusy(false)
    }
  }

  async function stopSharing() {
    setBusy(true)
    if (isSharer) {
      const stream = localStreamRef.current
      localStreamRef.current = null
      stream?.getTracks().forEach((track) => { track.onended = null; track.stop() })
      setLocalStream(null)
    }
    const result = await onStop()
    if (!result.ok) setError(result.message)
    setBusy(false)
  }

  async function toggleFullscreen() {
    const element = fullscreenRef.current
    if (!element) return
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen()
      else await element.requestFullscreen()
    } catch {
      setError('Fullscreen is not available in this browser.')
    }
  }

  return (
    <div className="screen-share-root">
      {(() => { const action = <div className="screen-share-action">
        {sharing ? (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void stopSharing()} title="Stop sharing"><Square size={15} /> Stop sharing</button>
        ) : (
          <button className="secondary-button" type="button" disabled={busy} onClick={() => void startSharing()} title="Share screen">{busy ? 'Opening picker…' : <><MonitorUp size={15} /> Share Screen</>}</button>
        )}
      </div>; return controlTarget ? createPortal(action, controlTarget) : action })()}
      {error && <p className="screen-share-error" role="alert">{error}</p>}
      {sharing && (
        <section className="screen-share-panel" aria-labelledby="screen-share-title">
          <div className="screen-share-heading">
            <div><span className="panel-kicker">LIVE SCREEN</span><h2 id="screen-share-title"><UsersRound size={17} /> {isSharer ? 'You are sharing' : `${sharer?.nickname ?? 'A participant'} is sharing`}</h2></div>
            <button className="control-icon" type="button" onClick={() => void toggleFullscreen()} aria-label={fullscreen ? 'Exit screen fullscreen' : 'Fullscreen shared screen'}><Maximize2 size={17} /></button>
          </div>
          <div className="screen-share-video-frame" ref={fullscreenRef}>
            {isSharer ? (
              <video ref={localVideoRef} className="screen-share-video" autoPlay playsInline muted />
            ) : (
              <video ref={remoteVideoRef} className="screen-share-video" autoPlay playsInline controls />
            )}
            {!isSharer && !remoteStream && <p className="screen-share-wait">Waiting for the sharer's screen…</p>}
            <ReactionLayer reactions={reactions} overlay />
            <MessagePopups messages={messagePopups} overlay />
          </div>
          {remotePlayBlocked && <button className="secondary-button" type="button" onClick={() => { void remoteVideoRef.current?.play().then(() => setRemotePlayBlocked(false)).catch(() => setRemotePlayBlocked(true)) }}>Click to play shared screen</button>}
          {isSharer && <p className="screen-share-note">Your preview is muted. Choose a browser tab and enable tab audio in the browser picker when available.</p>}
        </section>
      )}
    </div>
  )
}
