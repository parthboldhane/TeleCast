import { useState } from 'react'
import type { Nickname } from '../types'

const STORAGE_KEY = 'telecast.nickname'
export const NICKNAME_MAX_LENGTH = 32

function readNickname(): Nickname | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)?.trim()
    return value && value.length <= NICKNAME_MAX_LENGTH ? value : null
  } catch {
    return null
  }
}

export function useNickname() {
  const [nickname, setNickname] = useState<Nickname | null>(readNickname)

  function saveNickname(value: string): boolean {
    const nextNickname = value.trim()
    if (!nextNickname || nextNickname.length > NICKNAME_MAX_LENGTH) return false
    try {
      window.localStorage.setItem(STORAGE_KEY, nextNickname)
    } catch {
      // Keep the current session usable when browser storage is unavailable.
    }
    setNickname(nextNickname)
    return true
  }

  function clearNickname() {
    window.localStorage.removeItem(STORAGE_KEY)
  }

  return { nickname, saveNickname, clearNickname }
}
