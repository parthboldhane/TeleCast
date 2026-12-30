import { useState } from 'react'
import { useNickname } from './hooks/useNickname'
import { HomePage } from './pages/HomePage'
import { WelcomePage } from './pages/WelcomePage'

export default function App() {
  const { nickname, saveNickname } = useNickname()
  const [editing, setEditing] = useState(false)

  if (!nickname || editing) {
    return (
      <WelcomePage
        initialNickname={editing ? nickname ?? '' : ''}
        isEditing={editing}
        onCancel={editing ? () => setEditing(false) : undefined}
        onContinue={(nextNickname) => {
          saveNickname(nextNickname)
          setEditing(false)
        }}
      />
    )
  }

  return <HomePage nickname={nickname} onEditNickname={() => setEditing(true)} />
}
