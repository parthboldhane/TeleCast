import { useEffect, useId, useRef, useState } from 'react'

type FilmStripGreetingProps = {
  nickname: string
}

const START_X = 8
const END_X = 842
const REWIND_MS = 760
const PAUSE_MS = 140
const UNROLL_MS = 1520
const REVEAL_MS = 420

const TOP_CURVE_D = 'M 10,22 C 180,29 310,13 475,18 C 630,23 730,10 850,19'
const BOT_CURVE_D = 'M 10,92 C 180,99 310,85 475,90 C 630,96 730,82 850,91'
const RIBBON_D = `${TOP_CURVE_D} L 850,91 C 730,82 630,96 475,90 C 310,85 180,99 10,92 Z`

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function yAtX(curve: SVGPathElement, len: number, targetX: number): number {
  let lo = 0
  let hi = len
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5
    if (curve.getPointAtLength(mid).x < targetX) lo = mid
    else hi = mid
  }
  return curve.getPointAtLength((lo + hi) * 0.5).y
}

export function FilmStripGreeting({ nickname }: FilmStripGreetingProps) {
  const rawId = useId()
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, '')

  const topEdgeRef = useRef<SVGPathElement>(null)
  const botEdgeRef = useRef<SVGPathElement>(null)
  const sprocketCutoutsRef = useRef<SVGGElement>(null)
  const sprocketRimsRef = useRef<SVGGElement>(null)
  const frameDividersRef = useRef<SVGGElement>(null)
  const clipRectRef = useRef<SVGRectElement>(null)
  const canisterRef = useRef<SVGGElement>(null)
  const rollSheenRef = useRef<SVGRectElement>(null)
  const knobStripeRef = useRef<SVGLineElement>(null)
  const greetingTextRef = useRef<SVGTextElement>(null)

  const animatingRef = useRef(false)
  const rafRef = useRef(0)
  const startTimerRef = useRef(0)
  const reducedMotionRef = useRef(false)
  const [isAnimating, setIsAnimating] = useState(false)

  const upperName = nickname.toUpperCase()
  const displayLabel = `HEY, ${upperName} .`
  // Keep short names at the exact 35px reference scale; step down smoothly for long nicknames.
  const greetingFontSize =
    displayLabel.length > 26
      ? 21
      : displayLabel.length > 20
        ? 25
        : displayLabel.length > 14
          ? 29
          : 35

  const renderAt = (progress: number, textOpacity: number) => {
    const x = START_X + (END_X - START_X) * progress
    canisterRef.current?.setAttribute('transform', `translate(${x.toFixed(2)}, 0)`)
    // Pixel-lock the film strip right edge inside the canister velvet lip.
    clipRectRef.current?.setAttribute('width', Math.max(0, x + 2).toFixed(2))
    const phase = progress * Math.PI * 5
    rollSheenRef.current?.setAttribute('x', (18 + Math.sin(phase) * 14).toFixed(1))
    const stripeX = (30 + Math.sin(phase * 1.4) * 4.2).toFixed(1)
    knobStripeRef.current?.setAttribute('x1', stripeX)
    knobStripeRef.current?.setAttribute('x2', stripeX)
    greetingTextRef.current?.setAttribute('opacity', textOpacity.toFixed(3))
  }

  const playUnroll = (includeRewind: boolean) => {
    if (animatingRef.current) return
    if (reducedMotionRef.current) {
      renderAt(1, 1)
      return
    }

    animatingRef.current = true
    setIsAnimating(true)
    window.cancelAnimationFrame(rafRef.current)

    const t0 = performance.now()
    const rewindMs = includeRewind ? REWIND_MS : 0
    const pauseMs = includeRewind ? PAUSE_MS : 0
    const totalMs = rewindMs + pauseMs + UNROLL_MS + REVEAL_MS

    const tick = (now: number) => {
      const dt = now - t0
      if (dt < rewindMs) {
        const p = easeInOutCubic(dt / rewindMs)
        renderAt(1 - p, Math.max(0, 1 - p * 2.8))
      } else if (dt < rewindMs + pauseMs) {
        renderAt(0, 0)
      } else if (dt < rewindMs + pauseMs + UNROLL_MS) {
        const p = easeOutCubic((dt - rewindMs - pauseMs) / UNROLL_MS)
        // Reveal greeting gently as the film strip finishes unrolling into position.
        const textP = Math.max(0, Math.min(1, (p - 0.72) / 0.28))
        renderAt(p, textP)
      } else if (dt < totalMs) {
        const textP = Math.min(1, (dt - rewindMs - pauseMs - UNROLL_MS) / REVEAL_MS)
        renderAt(1, Math.max(0.95, textP))
      } else {
        renderAt(1, 1)
        animatingRef.current = false
        setIsAnimating(false)
        return
      }
      rafRef.current = window.requestAnimationFrame(tick)
    }

    rafRef.current = window.requestAnimationFrame(tick)
  }

  // Generate rounded 35mm sprocket perforations and faint internal frame dividers along the exact S-curves.
  useEffect(() => {
    const topEdge = topEdgeRef.current
    const botEdge = botEdgeRef.current
    const cutouts = sprocketCutoutsRef.current
    const rims = sprocketRimsRef.current
    const dividers = frameDividersRef.current
    if (!topEdge || !botEdge || !cutouts || !rims || !dividers) return

    const NS = 'http://www.w3.org/2000/svg'
    cutouts.innerHTML = ''
    rims.innerHTML = ''
    dividers.innerHTML = ''

    const topLen = topEdge.getTotalLength()
    const botLen = botEdge.getTotalLength()

    const addSprocket = (path: SVGPathElement, dist: number, yOffset: number) => {
      const p1 = path.getPointAtLength(dist)
      const p2 = path.getPointAtLength(Math.min(path.getTotalLength(), dist + 1))
      const deg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI
      const tf = `translate(${p1.x.toFixed(1)}, ${(p1.y + yOffset).toFixed(1)}) rotate(${deg.toFixed(2)})`

      const hole = document.createElementNS(NS, 'rect')
      hole.setAttribute('x', '-3.2')
      hole.setAttribute('y', '-2.2')
      hole.setAttribute('width', '6.4')
      hole.setAttribute('height', '4.4')
      hole.setAttribute('rx', '1.15')
      hole.setAttribute('transform', tf)
      cutouts.appendChild(hole)

      const rim = document.createElementNS(NS, 'rect')
      rim.setAttribute('x', '-3.2')
      rim.setAttribute('y', '-2.2')
      rim.setAttribute('width', '6.4')
      rim.setAttribute('height', '4.4')
      rim.setAttribute('rx', '1.15')
      rim.setAttribute('transform', tf)
      rims.appendChild(rim)
    }

    for (let d = 14; d < topLen - 8; d += 17.5) {
      addSprocket(topEdge, d, 6.2)
      addSprocket(botEdge, d, -6.2)
    }

    for (let fx = 285; fx < 820; fx += 140) {
      const yt = yAtX(topEdge, topLen, fx) + 12
      const yb = yAtX(botEdge, botLen, fx) - 12
      const line = document.createElementNS(NS, 'line')
      line.setAttribute('x1', String(fx))
      line.setAttribute('y1', yt.toFixed(1))
      line.setAttribute('x2', String(fx))
      line.setAttribute('y2', yb.toFixed(1))
      dividers.appendChild(line)
    }
  }, [])

  // Run initial left -> right rolling entrance on HomePage mount & respect prefers-reduced-motion.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionRef.current = mq.matches

    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotionRef.current = event.matches
      if (event.matches) {
        window.clearTimeout(startTimerRef.current)
        window.cancelAnimationFrame(rafRef.current)
        animatingRef.current = false
        setIsAnimating(false)
        renderAt(1, 1)
      }
    }
    mq.addEventListener('change', onMotionChange)

    if (mq.matches) {
      renderAt(1, 1)
    } else {
      renderAt(0, 0)
      startTimerRef.current = window.setTimeout(() => {
        playUnroll(false)
      }, 180)
    }

    return () => {
      mq.removeEventListener('change', onMotionChange)
      window.clearTimeout(startTimerRef.current)
      window.cancelAnimationFrame(rafRef.current)
      animatingRef.current = false
    }
  }, [])

  const idAcetate = `${uid}-acetate`
  const idCenterSheen = `${uid}-sheen`
  const idVerticalGloss = `${uid}-vgloss`
  const idTailFade = `${uid}-tailfade`
  const idTailMask = `${uid}-tailmask`
  const idRollClip = `${uid}-rollclip`
  const idSprocketMask = `${uid}-sprocketmask`
  const idCapMetal = `${uid}-capmetal`
  const idCylinderBody = `${uid}-cylbody`
  const idRimHighlight = `${uid}-rim`
  const idIvoryGlow = `${uid}-glow`
  const idCanisterShadow = `${uid}-shadow`

  return (
    <h1 id="home-title" className="film-greeting-heading">
      <button
        type="button"
        className={`film-greeting-trigger${isAnimating ? ' is-animating' : ''}`}
        onClick={() => playUnroll(true)}
        aria-disabled={isAnimating}
        aria-label={`Hey, ${nickname}. Click to rewind and replay film strip greeting`}
        title={isAnimating ? undefined : 'Click to replay greeting'}
      >
        <svg
          className="film-strip-svg"
          viewBox="0 0 920 112"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={idAcetate} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#101318" stopOpacity="0.16" />
              <stop offset="7%" stopColor="#101318" stopOpacity="0.82" />
              <stop offset="44%" stopColor="#252A32" stopOpacity="0.72" />
              <stop offset="80%" stopColor="#101318" stopOpacity="0.86" />
              <stop offset="100%" stopColor="#101318" stopOpacity="0.96" />
            </linearGradient>

            <radialGradient id={idCenterSheen} cx="46%" cy="54%" r="36%" fx="46%" fy="54%">
              <stop offset="0%" stopColor="#E9E9E7" stopOpacity="0.18" />
              <stop offset="55%" stopColor="#E9E9E7" stopOpacity="0.045" />
              <stop offset="100%" stopColor="#101318" stopOpacity="0" />
            </radialGradient>

            <linearGradient id={idVerticalGloss} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#E9E9E7" stopOpacity="0.14" />
              <stop offset="20%" stopColor="#E9E9E7" stopOpacity="0.01" />
              <stop offset="78%" stopColor="#101318" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#E9E9E7" stopOpacity="0.1" />
            </linearGradient>

            <linearGradient id={idTailFade} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#000" stopOpacity="0" />
              <stop offset="5.5%" stopColor="#fff" stopOpacity="1" />
              <stop offset="100%" stopColor="#fff" stopOpacity="1" />
            </linearGradient>
            <mask id={idTailMask}>
              <rect x="0" y="0" width="920" height="112" fill={`url(#${idTailFade})`} />
            </mask>

            <clipPath id={idRollClip}>
              <rect ref={clipRectRef} x="0" y="0" width="10" height="112" />
            </clipPath>

            <mask id={idSprocketMask}>
              <rect x="0" y="0" width="920" height="112" fill="#fff" />
              <g ref={sprocketCutoutsRef} fill="#000" />
            </mask>

            <linearGradient id={idCapMetal} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#101318" />
              <stop offset="20%" stopColor="#252A32" />
              <stop offset="40%" stopColor="#858A90" />
              <stop offset="51%" stopColor="#E9E9E7" />
              <stop offset="63%" stopColor="#5D6268" />
              <stop offset="85%" stopColor="#252A32" />
              <stop offset="100%" stopColor="#101318" />
            </linearGradient>

            <linearGradient id={idCylinderBody} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#101318" />
              <stop offset="22%" stopColor="#252A32" />
              <stop offset="40%" stopColor="#353A42" />
              <stop offset="54%" stopColor="#101318" />
              <stop offset="80%" stopColor="#252A32" />
              <stop offset="100%" stopColor="#101318" />
            </linearGradient>

            <linearGradient id={idRimHighlight} x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#252A32" />
              <stop offset="48%" stopColor="#E9E9E7" />
              <stop offset="100%" stopColor="#252A32" />
            </linearGradient>

            <filter id={idIvoryGlow} x="-10%" y="-40%" width="120%" height="180%">
              <feGaussianBlur stdDeviation="1.8" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>

            <filter id={idCanisterShadow} x="-30%" y="-20%" width="160%" height="140%">
              <feDropShadow dx="-4" dy="3" stdDeviation="5" floodColor="#101318" floodOpacity="0.82" />
            </filter>
          </defs>

          {/* Slim S-curved 35mm photographic film strip unrolling smoothly behind the moving canister */}
          <g clipPath={`url(#${idRollClip})`} mask={`url(#${idTailMask})`}>
            <g mask={`url(#${idSprocketMask})`}>
              <path d={RIBBON_D} fill={`url(#${idAcetate})`} />
              <path d={RIBBON_D} fill={`url(#${idCenterSheen})`} />
              <path d={RIBBON_D} fill={`url(#${idVerticalGloss})`} />
              <g ref={frameDividersRef} stroke="#E9E9E7" strokeOpacity="0.065" strokeWidth="1" />
            </g>

            <g ref={sprocketRimsRef} fill="none" stroke="#E9E9E7" strokeOpacity="0.14" strokeWidth="0.6" />

            <path
              ref={topEdgeRef}
              d={TOP_CURVE_D}
              fill="none"
              stroke="#E9E9E7"
              strokeOpacity="0.34"
              strokeWidth="1"
            />
            <path
              ref={botEdgeRef}
              d={BOT_CURVE_D}
              fill="none"
              stroke="#E9E9E7"
              strokeOpacity="0.28"
              strokeWidth="1"
            />

            <text x="72" y="32" fill="#E9E9E7" fillOpacity="0.38" fontFamily="ui-monospace, monospace" fontSize="6.4" letterSpacing="1.4">
              TELECAST 400 · 35MM
            </text>
            <text x="652" y="83" fill="#E9E9E7" fillOpacity="0.32" fontFamily="ui-monospace, monospace" fontSize="6" letterSpacing="1.2">
              12A  ▸  13A  ▸  14A
            </text>

            <text
              ref={greetingTextRef}
              x="76"
              y="69"
              fill="#E9E9E7"
              filter={`url(#${idIvoryGlow})`}
              fontFamily="Manrope, 'DM Sans', sans-serif"
              fontSize={greetingFontSize}
              fontWeight="600"
              letterSpacing="4"
              opacity="0"
            >
              {displayLabel}
            </text>
          </g>

          {/* Physically rolling 35mm film canister */}
          <g ref={canisterRef} transform={`translate(${START_X}, 0)`} filter={`url(#${idCanisterShadow})`}>
            <rect x="-2" y="17" width="8" height="76" rx="1.5" fill="#101318" />
            <line x1="2" y1="18" x2="2" y2="92" stroke="#E9E9E7" strokeOpacity="0.22" strokeWidth="0.7" />
            <g>
              <rect x="24" y="4" width="12" height="9" rx="1.8" fill={`url(#${idCapMetal})`} />
              <line ref={knobStripeRef} x1="30" y1="5" x2="30" y2="12" stroke="#101318" strokeOpacity="0.55" strokeWidth="1.4" />
              <rect x="19" y="11" width="22" height="3.5" rx="1" fill={`url(#${idRimHighlight})`} />
            </g>
            <rect x="4" y="14" width="52" height="9" rx="2.2" fill={`url(#${idCapMetal})`} />
            <rect x="4" y="23" width="52" height="65" fill={`url(#${idCylinderBody})`} />
            <rect ref={rollSheenRef} x="16" y="23" width="10" height="65" fill="#E9E9E7" fillOpacity="0.1" />
            <rect x="8.5" y="34" width="43" height="43" rx="2" fill="#101318" fillOpacity="0.72" stroke="#252A32" strokeWidth="0.9" />
            <line x1="8.5" y1="47.5" x2="51.5" y2="47.5" stroke="#E9E9E7" strokeOpacity="0.18" strokeWidth="0.7" />
            <line x1="8.5" y1="63.5" x2="51.5" y2="63.5" stroke="#E9E9E7" strokeOpacity="0.18" strokeWidth="0.7" />
            <text x="30" y="43.5" textAnchor="middle" fill="#E9E9E7" fillOpacity="0.9" fontFamily="Manrope, sans-serif" fontSize="6.4" fontWeight="700" letterSpacing="0.9">
              TELECAST
            </text>
            <text x="30" y="60" textAnchor="middle" fill="#E9E9E7" fontFamily="Manrope, sans-serif" fontSize="12.5" fontWeight="700" letterSpacing="0.6">
              400
            </text>
            <text x="30" y="72.5" textAnchor="middle" fill="#E9E9E7" fillOpacity="0.64" fontFamily="ui-monospace, monospace" fontSize="5.5" letterSpacing="0.55">
              35MM · CINE
            </text>
            <rect x="4" y="88" width="52" height="9" rx="2.2" fill={`url(#${idCapMetal})`} />
            <rect x="4" y="14" width="52" height="83" rx="2.4" fill="none" stroke="#252A32" strokeWidth="1" />
            <rect x="4.5" y="14.5" width="51" height="82" rx="2" fill="none" stroke="#E9E9E7" strokeOpacity="0.18" strokeWidth="0.7" />
          </g>
        </svg>
      </button>
    </h1>
  )
}
