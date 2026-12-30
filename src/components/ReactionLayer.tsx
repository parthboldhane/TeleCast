import { useEffect, useRef, useState } from 'react'
import type { AnimationItem } from 'lottie-web'
import type { ReactionEmoji, ReactionEvent } from '../types/rooms'

export const REACTION_OPTIONS: readonly ReactionEmoji[] = ['😱', '👻', '😨', '😂', '❤️', '😭', '😮', '👏', '🔥']
const loadEmojiAnimation: Record<ReactionEmoji, () => Promise<{ default: object }>> = {
  '😱': () => import('../assets/reactions/1f631.json'),
  '👻': () => import('../assets/reactions/1f47b.json'),
  '😨': () => import('../assets/reactions/1f628.json'),
  '😂': () => import('../assets/reactions/1f602.json'),
  '❤️': () => import('../assets/reactions/2764.json'),
  '😭': () => import('../assets/reactions/1f62d.json'),
  '😮': () => import('../assets/reactions/1f62e.json'),
  '👏': () => import('../assets/reactions/1f44f.json'),
  '🔥': () => import('../assets/reactions/1f525.json'),
}

type AnimatedReactionIconProps = { emoji: ReactionEmoji; className?: string }

function AnimatedReactionIcon({ emoji, className = '' }: AnimatedReactionIconProps) {
  const targetRef = useRef<HTMLSpanElement>(null)
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setReducedMotion(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const target = targetRef.current
    if (!target || reducedMotion) return
    let cancelled = false
    let animation: AnimationItem | undefined
    setFailed(false)
    void Promise.all([
      import('lottie-web/build/player/lottie_light.min.js'),
      loadEmojiAnimation[emoji](),
    ]).then(([{ default: lottie }, { default: animationData }]) => {
      if (cancelled || !target) return
      animation = lottie.loadAnimation({
        container: target,
        renderer: 'svg',
        loop: true,
        autoplay: true,
        animationData: structuredClone(animationData),
        rendererSettings: { preserveAspectRatio: 'xMidYMid meet', progressiveLoad: true },
      })
    }).catch(() => {
      if (!cancelled) setFailed(true)
    })
    return () => {
      cancelled = true
      animation?.destroy()
    }
  }, [emoji, reducedMotion])

  return <span className={`animated-reaction-icon ${className}`} ref={targetRef} aria-hidden="true">{reducedMotion || failed ? emoji : null}</span>
}

type ReactionLayerProps = { reactions: ReactionEvent[]; overlay?: boolean }

export function ReactionLayer({ reactions, overlay = false }: ReactionLayerProps) {
  if (reactions.length === 0) return null
  return (
    <div className={`reaction-layer${overlay ? ' reaction-layer-overlay' : ''}`} aria-hidden="true">
      {reactions.map((reaction) => {
        const spooky = reaction.emoji === '😱' || reaction.emoji === '👻' || reaction.emoji === '😨'
        const offset = [...reaction.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 70
        return <div className={`reaction-burst${spooky ? ' is-spooky' : ''}`} key={reaction.id} style={{ left: `${15 + offset}%` }}>
          <AnimatedReactionIcon emoji={reaction.emoji} />
          <span className="reaction-sender">{reaction.senderNickname}</span>
        </div>
      })}
    </div>
  )
}

type ReactionPickerProps = { onReact: (emoji: ReactionEmoji) => void; error?: string; compact?: boolean }

export function ReactionPicker({ onReact, error, compact = false }: ReactionPickerProps) {
  return <section className={`reaction-tray${compact ? ' reaction-tray-compact' : ''}`} aria-label="Send a room reaction">
    {!compact && <div className="reaction-tray-heading"><div><span className="panel-kicker">SAY IT WITH AN EMOJI</span><p>React to the moment</p></div></div>}
    <div className="reaction-buttons">
      {REACTION_OPTIONS.map((emoji) => <button key={emoji} type="button" className="reaction-button" onClick={() => onReact(emoji)} aria-label={`Send ${emoji} reaction`} title={`React ${emoji}`}>{emoji}</button>)}
    </div>
    <p className="reaction-attribution"><a href="https://googlefonts.github.io/noto-emoji-animation/" target="_blank" rel="noreferrer">Noto Animated Emoji by Google</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></p>
    {error && <p className="reaction-error" role="alert">{error}</p>}
  </section>
}
