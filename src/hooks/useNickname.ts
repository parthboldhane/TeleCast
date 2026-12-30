import { useState } from 'react'
import type { Nickname } from '../types'

const STORAGE_KEY = 'telecast.nickname'

function readNickname(): Nickname | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)?.trim()
    return value ? value : null
  } catch {
    return null
  }
}

export function useNickname() {
  const [nickname, setNickname] = useState<Nickname | null>(readNickname)

  function saveNickname(value: string) {
    const nextNickname = value.trim()
    if (!nextNickname) return
    try {
      window.localStorage.setItem(STORAGE_KEY, nextNickname)
    } catch {
      // Keep the current session usable when browser storage is unavailable.
    }
    setNickname(nextNickname)
  }

  return { nickname, saveNickname }
}
