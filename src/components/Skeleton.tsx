type SkeletonProps = { className?: string }

export function Skeleton({ className = '' }: SkeletonProps) {
  return <span className={`skeleton-block${className ? ` ${className}` : ''}`} aria-hidden="true" />
}
