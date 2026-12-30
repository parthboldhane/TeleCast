import { ArrowUpRight, Plus, UsersRound } from 'lucide-react'

type FeatureCardProps = {
  title: string
  description: string
  kind: 'create' | 'join'
  disabled?: boolean
  onClick: () => void
}

export function FeatureCard({ title, description, kind, disabled = false, onClick }: FeatureCardProps) {
  const Icon = kind === 'create' ? Plus : UsersRound
  return (
    <button className="feature-card" type="button" onClick={onClick} disabled={disabled}>
      <div className="feature-topline">
        <span className={`feature-icon ${kind}`}><Icon size={21} strokeWidth={1.8} /></span>
        <span className="feature-action">{kind === 'create' ? 'Start a room' : 'Enter a code'}</span>
      </div>
      <span className="feature-card-title">{title}</span>
      <span className="feature-card-description">{description}</span>
      <div className="feature-bottom">
        <span>{disabled ? 'Please wait…' : 'Ready when you are'}</span>
        <ArrowUpRight size={17} aria-hidden="true" />
      </div>
    </button>
  )
}
