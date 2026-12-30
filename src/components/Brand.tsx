export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand" aria-label="TeleCast, Turning Distance into Togetherness">
      <span className="brand-mark" aria-hidden="true">t</span>
      <span className="brand-copy">
        <span className="brand-name">TeleCast</span>
        {!compact && <span className="brand-tagline">Turning Distance into Togetherness.</span>}
      </span>
    </div>
  )
}
