let apiPromise: Promise<typeof YT> | null = null

export function loadYouTubeIframeApi(): Promise<typeof YT> {
  if (window.YT?.Player) return Promise.resolve(window.YT)
  if (apiPromise) return apiPromise

  apiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.async = true
    script.onerror = () => {
      if (window.onYouTubeIframeAPIReady === handleReady) window.onYouTubeIframeAPIReady = previousReady
      apiPromise = null
      reject(new Error('YouTube could not load. Check your connection and try again.'))
    }
    const handleReady = () => {
      previousReady?.()
      if (window.YT?.Player) resolve(window.YT)
      else {
        apiPromise = null
        reject(new Error('YouTube player API did not become available.'))
      }
    }
    window.onYouTubeIframeAPIReady = handleReady
    document.head.appendChild(script)
  })

  return apiPromise
}
