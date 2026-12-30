import { ArrowUpRight, Plus, UsersRound } from 'lucide-react'

type FeatureCardProps = {
  title: string
  description: string
  kind: 'create' | 'join'
}

export function FeatureCard({ title, description, kind }: FeatureCardProps) {
  const Icon = kind === 'create' ? Plus : UsersRound
  return (
    <article className="feature-card" aria-label={`${title}, coming soon`}>
      <div className="feature-topline">
        <span className={`feature-icon ${kind}`}><Icon size={21} strokeWidth={1.8} /></span>
        <span className="coming-soon">Coming next</span>
      </div>
      <h2>{title}</h2>
      <p>{description}</p>
      <div className="feature-bottom">
        <span>Stay tuned</span>
        <ArrowUpRight size={17} aria-hidden="true" />
      </div>
    </article>
  )
}
