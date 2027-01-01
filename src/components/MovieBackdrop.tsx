import { memo, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { MOVIE_POSTERS, resolveLocalPosterUrl, type MoviePoster } from '../data/moviePosters'

type MovieBackdropProps = {
  /** Softly dims and calms the field while the nickname card is open, without restarting WebGL. */
  dimmed?: boolean
  /** Called once as the intro forward glide eases into its ambient hero cruise. */
  onIntroComplete?: () => void
}

type FloatingCard = {
  group: THREE.Group
  posterIndex: number
  spiralAngle: number
  radialBias: number
  radialJitter: number
  z: number
  speedMul: number
  floatAmpX: number
  floatAmpY: number
  floatFreq: number
  phase: number
  baseRotX: number
  baseRotY: number
  baseRotZ: number
  rotDriftAmp: number
  scale: number
}

const CARD_WIDTH = 2.0
const CARD_HEIGHT = 3.0
const CARD_ASPECT = CARD_WIDTH / CARD_HEIGHT

// Deep open-space Z span (no enclosing walls, ceiling, or floor).
const FAR_Z = -48
const NEAR_Z = 10.5
const Z_SPAN = NEAR_Z - FAR_Z

// Flowing diagonal vortex orientation (~32° tilt matching the cinematic reference composition).
const DIAGONAL_TILT = 0.56
const GOLDEN_ANGLE = 2.399963229728653

// Forward camera journey & independent continuous ambient motion:
// Camera intro burst smoothly eases out to 0, while ambient poster flow keeps running forever.
const INTRO_DURATION = 3.6
const INTRO_REVEAL_AT = 2.7
const INTRO_BURST_SPEED = 20.0
const CRUISE_SPEED = 5.4
const DIMMED_SPEED = 3.8

/** Holds energetic burst briefly, then smoothly eases out into the lively ambient flow. */
function computeIntroDecel(progress: number): number {
  const hold = 0.2
  if (progress <= hold) {
    return 0.06 * (progress / hold)
  }
  const t = (progress - hold) / (1 - hold)
  return 0.06 + 0.94 * easeOutCubic(t)
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

function createFallbackTexture(poster: MoviePoster): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 400
  canvas.height = 600
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 400, 600)
    grad.addColorStop(0, '#191511')
    grad.addColorStop(0.55, '#0b0a09')
    grad.addColorStop(1, '#231b12')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 400, 600)

    ctx.strokeStyle = 'rgba(216, 190, 138, 0.28)'
    ctx.lineWidth = 2
    ctx.strokeRect(20, 20, 360, 560)

    ctx.fillStyle = 'rgba(216, 190, 138, 0.65)'
    ctx.font = '600 17px Manrope, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(String(poster.year), 200, 276)

    ctx.fillStyle = 'rgba(245, 240, 230, 0.85)'
    ctx.font = '500 30px "Cormorant Garamond", Georgia, serif'
    ctx.fillText(poster.title.slice(0, 20), 200, 324)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function applyCoverCrop(texture: THREE.Texture, imageWidth: number, imageHeight: number, targetAspect: number) {
  if (!imageWidth || !imageHeight) return
  const imageAspect = imageWidth / imageHeight
  if (imageAspect > targetAspect) {
    const repeatX = targetAspect / imageAspect
    texture.repeat.set(repeatX, 1)
    texture.offset.set((1 - repeatX) * 0.5, 0)
  } else {
    const repeatY = imageAspect / targetAspect
    texture.repeat.set(1, repeatY)
    texture.offset.set(0, (1 - repeatY) * 0.5)
  }
  texture.needsUpdate = true
}

export const MovieBackdrop = memo(function MovieBackdrop({
  dimmed = false,
  onIntroComplete,
}: MovieBackdropProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const dimmedRef = useRef(dimmed)
  const onIntroCompleteRef = useRef(onIntroComplete)
  const [webglFailed, setWebglFailed] = useState(false)

  useEffect(() => {
    dimmedRef.current = dimmed
  }, [dimmed])

  useEffect(() => {
    onIntroCompleteRef.current = onIntroComplete
  }, [onIntroComplete])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      })
    } catch {
      setWebglFailed(true)
      onIntroCompleteRef.current?.()
      return
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let reducedMotion = prefersReducedMotion.matches
    const compact = container.clientWidth < 720

    renderer.setClearColor(0x040404, 1)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    // Preserve faithful original movie poster colors without ACES filmic compression.
    renderer.toneMapping = THREE.NoToneMapping
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.domElement.className = 'movie-backdrop-canvas'
    renderer.domElement.setAttribute('aria-hidden', 'true')
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x040404)
    const fog = new THREE.FogExp2(0x040404, 0.031)
    scene.fog = fog

    const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 110)
    let baseFov = 52
    let introFovBoost = 16

    const updateSize = () => {
      const width = Math.max(container.clientWidth, 1)
      const height = Math.max(container.clientHeight, 1)
      const aspect = width / height
      camera.aspect = aspect
      baseFov = aspect < 0.78 ? 64 : aspect < 1.1 ? 56 : 52
      introFovBoost = aspect < 0.78 ? 12 : 16
      camera.fov = reducedMotion ? baseFov : baseFov + introFovBoost
      camera.updateProjectionMatrix()
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      renderer.setSize(width, height, false)
    }
    updateSize()

    const rand = seededRandom(20270101)
    const disposableTextures: THREE.Texture[] = []
    const disposableGeometries: THREE.BufferGeometry[] = []
    const disposableMaterials: THREE.Material[] = []

    // Exact 2:3 floating poster plane + hairline dark-champagne edge outline for separation on pure black.
    const cardGeo = new THREE.PlaneGeometry(CARD_WIDTH, CARD_HEIGHT)
    const borderPts = [
      new THREE.Vector3(-CARD_WIDTH * 0.5, -CARD_HEIGHT * 0.5, 0.01),
      new THREE.Vector3(CARD_WIDTH * 0.5, -CARD_HEIGHT * 0.5, 0.01),
      new THREE.Vector3(CARD_WIDTH * 0.5, CARD_HEIGHT * 0.5, 0.01),
      new THREE.Vector3(-CARD_WIDTH * 0.5, CARD_HEIGHT * 0.5, 0.01),
    ]
    const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPts)
    const borderMat = new THREE.LineBasicMaterial({
      color: 0xd8be8a,
      transparent: true,
      opacity: 0.16,
    })
    disposableGeometries.push(cardGeo, borderGeo)
    disposableMaterials.push(borderMat)

    // One shared opaque material per unique poster (42 posters total) for crisp colors & fast rendering.
    const posterCount = MOVIE_POSTERS.length
    const posterMats: THREE.MeshBasicMaterial[] = []
    const posterReveals = new Float32Array(posterCount)
    const posterLoaded = new Uint8Array(posterCount)

    for (let i = 0; i < posterCount; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x100f0d })
      posterMats.push(mat)
      disposableMaterials.push(mat)
    }

    // Whole flowing diagonal cluster group (slowly twists & drifts as a living movie-poster universe).
    const fieldGroup = new THREE.Group()
    fieldGroup.rotation.z = DIAGONAL_TILT
    scene.add(fieldGroup)

    // Reuse all 42 registered posters across a lush, full-viewport layered 3D field:
    // rich central depth stream -> dense mid-field cluster -> wide outer & edge-bleeding cards.
    const totalCards = compact ? 84 : Math.max(posterCount * 3, 132)
    const cards: FloatingCard[] = []

    for (let i = 0; i < totalCards; i++) {
      const posterIndex = i % posterCount
      const progress = (i + rand() * 0.65) / totalCards
      const depthCurve = Math.pow(progress, 1.06)
      const z = FAR_Z + depthCurve * Z_SPAN

      // Golden-angle spiral avoids rigid rings, grids, or walls while filling all screen quadrants.
      const spiralAngle = i * GOLDEN_ANGLE + (rand() - 0.5) * 0.6

      // Balanced 4-band distribution reduces empty black gaps across center, sides, top, and bottom.
      const bandRoll = rand()
      const radialBias =
        bandRoll < 0.18
          ? 0.24 + rand() * 0.34 // Rich inner stream flowing subtly behind center text
          : bandRoll < 0.52
            ? 0.58 + rand() * 0.46 // Dense mid-inner diagonal cluster
            : bandRoll < 0.8
              ? 1.04 + rand() * 0.54 // Wide mid-outer coverage across top/bottom/left/right
              : 1.58 + rand() * 0.62 // Oversized outer & viewport-bleeding foreground posters

      const radialJitter = (rand() - 0.5) * 0.7

      // Varied 3D rotations so cards catch perspective organically instead of facing flat at the camera.
      const baseRotZ = (rand() - 0.5) * 0.56
      const baseRotY = (rand() - 0.5) * 0.78
      const baseRotX = (rand() - 0.5) * 0.5

      const scale =
        bandRoll > 0.78
          ? 1.18 + rand() * 0.38
          : bandRoll < 0.2
            ? 0.82 + rand() * 0.32
            : 0.92 + rand() * 0.38

      const group = new THREE.Group()
      const cardMesh = new THREE.Mesh(cardGeo, posterMats[posterIndex])
      const borderLoop = new THREE.LineLoop(borderGeo, borderMat)
      group.add(cardMesh, borderLoop)
      group.scale.setScalar(scale)
      fieldGroup.add(group)

      cards.push({
        group,
        posterIndex,
        spiralAngle,
        radialBias,
        radialJitter,
        z,
        speedMul: 0.78 + rand() * 0.44,
        floatAmpX: 0.24 + rand() * 0.34,
        floatAmpY: 0.22 + rand() * 0.32,
        floatFreq: 0.38 + rand() * 0.34,
        phase: rand() * Math.PI * 2,
        baseRotX,
        baseRotY,
        baseRotZ,
        rotDriftAmp: 0.075 + rand() * 0.065,
        scale,
      })
    }

    // Subtle directional motion streaks aligned with Z amplify the opening high-speed journey.
    const streakCount = compact ? 60 : 112
    const streakPositions = new Float32Array(streakCount * 6)
    const streakSeeds: Array<{ x: number; y: number; z: number; len: number; speedMul: number }> = []
    for (let i = 0; i < streakCount; i++) {
      const a = rand() * Math.PI * 2
      const r = 2.4 + rand() * 14.5
      streakSeeds.push({
        x: Math.cos(a) * r * 1.28,
        y: Math.sin(a) * r * 0.92,
        z: FAR_Z + rand() * Z_SPAN,
        len: 0.7 + rand() * 1.9,
        speedMul: 0.85 + rand() * 0.65,
      })
    }
    const streakGeo = new THREE.BufferGeometry()
    streakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3))
    const streakMat = new THREE.LineBasicMaterial({
      color: 0xe9d6ab,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    disposableGeometries.push(streakGeo)
    disposableMaterials.push(streakMat)
    const streaks = new THREE.LineSegments(streakGeo, streakMat)
    scene.add(streaks)

    // Sparse crisp dust specks drifting in the deep black outer void (matches reference atmosphere).
    const dustCount = compact ? 55 : 95
    const dustPositions = new Float32Array(dustCount * 3)
    const dustSpeeds = new Float32Array(dustCount)
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (rand() - 0.5) * 32
      dustPositions[i * 3 + 1] = (rand() - 0.5) * 20
      dustPositions[i * 3 + 2] = FAR_Z + rand() * Z_SPAN
      dustSpeeds[i] = 0.28 + rand() * 0.65
    }
    const dustGeo = new THREE.BufferGeometry()
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3))
    const dustMat = new THREE.PointsMaterial({
      color: 0xe6d2a4,
      size: 0.095,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
    disposableGeometries.push(dustGeo)
    disposableMaterials.push(dustMat)
    const dust = new THREE.Points(dustGeo, dustMat)
    scene.add(dust)

    // Load all 42 local poster assets once and share GPU textures across card instances.
    const textureLoader = new THREE.TextureLoader()
    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    let disposed = false

    MOVIE_POSTERS.forEach((poster, idx) => {
      textureLoader.load(
        resolveLocalPosterUrl(poster.src),
        (texture) => {
          if (disposed) {
            texture.dispose()
            return
          }
          texture.colorSpace = THREE.SRGBColorSpace
          texture.anisotropy = maxAnisotropy
          texture.minFilter = THREE.LinearMipmapLinearFilter
          texture.magFilter = THREE.LinearFilter
          const img = texture.image as HTMLImageElement | undefined
          if (img) applyCoverCrop(texture, img.naturalWidth || img.width, img.naturalHeight || img.height, CARD_ASPECT)
          disposableTextures.push(texture)
          posterMats[idx].map = texture
          posterMats[idx].needsUpdate = true
          posterLoaded[idx] = 1
        },
        undefined,
        () => {
          if (disposed) return
          const fallback = createFallbackTexture(poster)
          disposableTextures.push(fallback)
          posterMats[idx].map = fallback
          posterMats[idx].needsUpdate = true
          posterLoaded[idx] = 1
        },
      )
    })

    // Subtle pointer parallax (fades in smoothly after the intro glide settles).
    let pointerX = 0
    let pointerY = 0
    let smoothPointerX = 0
    let smoothPointerY = 0
    const onPointerMove = (event: PointerEvent) => {
      if (reducedMotion) return
      pointerX = (event.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2
      pointerY = (event.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2
    }
    const onPointerLeave = () => {
      pointerX = 0
      pointerY = 0
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerleave', onPointerLeave)

    const onMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches
      if (reducedMotion && !introNotified) {
        introNotified = true
        onIntroCompleteRef.current?.()
      }
    }
    prefersReducedMotion.addEventListener('change', onMotionChange)

    const resizeObserver = new ResizeObserver(updateSize)
    resizeObserver.observe(container)

    let contextLost = false
    const onContextLost = (event: Event) => {
      event.preventDefault()
      contextLost = true
    }
    const onContextRestored = () => {
      contextLost = false
    }
    renderer.domElement.addEventListener('webglcontextlost', onContextLost)
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored)

    let rafId = 0
    let lastTime = performance.now()
    let introElapsed = reducedMotion ? INTRO_DURATION : 0
    let totalElapsed = 0
    let dimAmount = dimmedRef.current ? 1 : 0
    let introNotified = false
    let tabHidden = document.hidden

    if (reducedMotion) {
      introNotified = true
      onIntroCompleteRef.current?.()
    }

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame)
      if (tabHidden || contextLost) {
        lastTime = now
        return
      }

      const delta = Math.min((now - lastTime) / 1000, 0.05)
      lastTime = now
      totalElapsed += delta

      const targetDim = dimmedRef.current ? 1 : 0
      dimAmount += (targetDim - dimAmount) * Math.min(1, delta * 3.0)

      if (!reducedMotion && introElapsed < INTRO_DURATION) {
        introElapsed = Math.min(INTRO_DURATION, introElapsed + delta)
      }
      const introProgress = Math.min(1, introElapsed / INTRO_DURATION)
      const settleEase = easeOutCubic(introProgress)
      const decelEase = computeIntroDecel(introProgress)

      if (!introNotified && (introElapsed >= INTRO_REVEAL_AT || reducedMotion)) {
        introNotified = true
        onIntroCompleteRef.current?.()
      }

      // Separate initial camera burst deceleration from continuous independent ambient poster flow.
      // ambientFlowSpeed never drops to zero during hero reveal or nickname entry.
      const ambientFlowSpeed = reducedMotion
        ? 0
        : CRUISE_SPEED * (1 - dimAmount) + DIMMED_SPEED * dimAmount
      const cameraBurstSpeed = reducedMotion
        ? 0
        : INTRO_BURST_SPEED * (1 - decelEase)
      const speedFactor = reducedMotion ? 0 : Math.max(0, Math.min(1, cameraBurstSpeed / INTRO_BURST_SPEED))
      const totalFlowSpeed = ambientFlowSpeed + cameraBurstSpeed

      // Gentle camera parallax & continuous roaming offset keeps the field alive behind centered UI.
      const parallaxStrength = reducedMotion ? 0 : settleEase
      smoothPointerX += (pointerX - smoothPointerX) * Math.min(1, delta * 1.9)
      smoothPointerY += (pointerY - smoothPointerY) * Math.min(1, delta * 1.9)

      const roamX = reducedMotion ? 0 : Math.sin(totalElapsed * 0.24) * 0.72 * (0.35 + 0.65 * settleEase)
      const roamY = reducedMotion ? 0 : Math.cos(totalElapsed * 0.19) * 0.46 * (0.35 + 0.65 * settleEase)

      camera.position.set(
        smoothPointerX * 0.95 * parallaxStrength + roamX,
        -smoothPointerY * 0.6 * parallaxStrength + roamY,
        11.8 + dimAmount * 0.55,
      )
      camera.lookAt(
        smoothPointerX * 0.28 * parallaxStrength,
        -smoothPointerY * 0.18 * parallaxStrength,
        -12,
      )

      // Subtle dynamic FOV settle reinforces the opening rush while easing smoothly into cruising depth.
      const targetFov = baseFov + introFovBoost * (0.2 * (1 - settleEase) + 0.8 * speedFactor)
      if (Math.abs(camera.fov - targetFov) > 0.02) {
        camera.fov = targetFov
        camera.updateProjectionMatrix()
      }

      // Whole cluster gently breathes & continuously rotates along the flowing diagonal axis.
      if (!reducedMotion) {
        fieldGroup.rotation.z = DIAGONAL_TILT + Math.sin(totalElapsed * 0.14) * 0.16 + totalElapsed * 0.028
        fieldGroup.position.x = Math.sin(totalElapsed * 0.16) * 0.56
        fieldGroup.position.y = Math.cos(totalElapsed * 0.13) * 0.36
      }

      // Keep pure-black depth atmospheric without hollowing out the dense mid/center field.
      fog.density = 0.026 + settleEase * 0.004 + dimAmount * 0.011
      borderMat.opacity = 0.16 * (1 - dimAmount * 0.32)

      // Bring each decoded poster up cleanly from obsidian to faithful original colors.
      const targetBrightness = (0.98 - settleEase * 0.03) * (1 - dimAmount * 0.32)
      for (let i = 0; i < posterCount; i++) {
        if (posterLoaded[i] && posterReveals[i] < 1) {
          posterReveals[i] = Math.min(1, posterReveals[i] + delta * 2.5)
        }
        const v = 0.012 + posterReveals[i] * (targetBrightness - 0.012)
        posterMats[i].color.setRGB(v, v, v)
      }

      // Advance floating posters continuously across the entire viewport & recycle smoothly.
      const aspectSpread = Math.min(1.42, Math.max(0.86, camera.aspect * 0.8))
      for (const card of cards) {
        if (!reducedMotion) {
          const cardVelocity = ambientFlowSpeed * card.speedMul + cameraBurstSpeed * (0.65 + 0.35 * card.speedMul)
          card.z += cardVelocity * delta * 0.85
          if (card.z > NEAR_Z) {
            card.z -= Z_SPAN
          }
        }

        const normDepth = Math.max(0, Math.min(1, (card.z - FAR_Z) / Z_SPAN))
        // Dense center core -> wide full-viewport spread filling top, bottom, left, and right.
        const coneRadius = 1.35 + Math.pow(normDepth, 1.38) * 10.6
        const radius = coneRadius * card.radialBias + card.radialJitter

        const angle = card.spiralAngle + totalElapsed * (reducedMotion ? 0 : 0.072) - normDepth * 0.48
        const floatX = reducedMotion ? 0 : Math.sin(totalElapsed * card.floatFreq + card.phase) * card.floatAmpX
        const floatY = reducedMotion ? 0 : Math.cos(totalElapsed * card.floatFreq * 0.85 + card.phase) * card.floatAmpY

        const x = Math.cos(angle) * radius * (1.46 * aspectSpread) + floatX
        const y = Math.sin(angle) * radius * 1.12 + floatY

        card.group.position.set(x, y, card.z)

        // Organic 3D card tilt + slight inward banking toward the central depth region.
        const bankY = -x * 0.036
        const bankX = y * 0.026
        const drift = reducedMotion ? 0 : Math.sin(totalElapsed * 0.52 + card.phase) * card.rotDriftAmp
        card.group.rotation.set(
          card.baseRotX + bankX + drift * 0.7,
          card.baseRotY + bankY + drift,
          card.baseRotZ + Math.cos(totalElapsed * 0.38 + card.phase) * card.rotDriftAmp * 0.55,
        )

        const horizonScale = Math.min(1, normDepth * 4.5)
        const nearScale = 1 + Math.pow(Math.max(0, normDepth - 0.6) / 0.4, 1.35) * 0.68
        card.group.scale.setScalar(card.scale * horizonScale * nearScale)
      }

      // Update directional speed streaks (strong during opening rush, gentle ambient glints afterward).
      const streakAttr = streakGeo.getAttribute('position') as THREE.BufferAttribute
      const streakArr = streakAttr.array as Float32Array
      const streakStretch = 0.28 + speedFactor * 2.8
      for (let i = 0; i < streakCount; i++) {
        const s = streakSeeds[i]
        if (!reducedMotion) {
          s.z += (totalFlowSpeed * 0.82 * s.speedMul + 0.9) * delta
          if (s.z > NEAR_Z + 2) s.z -= Z_SPAN
        }
        const base = i * 6
        streakArr[base] = s.x
        streakArr[base + 1] = s.y
        streakArr[base + 2] = s.z
        streakArr[base + 3] = s.x
        streakArr[base + 4] = s.y
        streakArr[base + 5] = s.z - s.len * streakStretch
      }
      streakAttr.needsUpdate = true
      streakMat.opacity = reducedMotion ? 0 : (0.055 + speedFactor * 0.32) * (1 - dimAmount * 0.4)

      // Gently drift sparse outer-void dust specks forward.
      const dustAttr = dustGeo.getAttribute('position') as THREE.BufferAttribute
      const dustArr = dustAttr.array as Float32Array
      if (!reducedMotion) {
        for (let i = 0; i < dustCount; i++) {
          const zIdx = i * 3 + 2
          dustArr[zIdx] += (totalFlowSpeed * 0.24 + dustSpeeds[i]) * delta
          if (dustArr[zIdx] > NEAR_Z + 1) {
            dustArr[zIdx] = FAR_Z
          }
        }
        dustAttr.needsUpdate = true
      }
      dustMat.opacity = (0.4 - dimAmount * 0.14) * (0.92 + Math.sin(totalElapsed * 0.6) * 0.08)

      renderer.render(scene, camera)
    }

    const onVisibilityChange = () => {
      tabHidden = document.hidden
      if (!tabHidden) lastTime = performance.now()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    rafId = window.requestAnimationFrame(renderFrame)

    return () => {
      disposed = true
      window.cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerleave', onPointerLeave)
      prefersReducedMotion.removeEventListener('change', onMotionChange)
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored)

      for (const geo of disposableGeometries) geo.dispose()
      for (const mat of disposableMaterials) mat.dispose()
      for (const tex of disposableTextures) tex.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [])

  return (
    <div
      className={`movie-backdrop${dimmed ? ' is-dimmed' : ''}${webglFailed ? ' is-fallback' : ''}`}
      aria-hidden="true"
    >
      <div className="movie-backdrop-canvas-wrap" ref={containerRef} />
      <div className="movie-backdrop-vignette" />
      <div className="movie-backdrop-grain" />
    </div>
  )
})
