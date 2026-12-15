const pad = (n) => String(n).padStart(2, '0')

// Durée cardio en secondes -> "MM:SS"
export const formatDuration = (secs) => `${pad(Math.floor(secs / 60))}:${pad(secs % 60)}`

const formatWeight = (w) => (Number(w) % 1 === 0 ? Number(w) : Number(w).toFixed(2))

// Série réellement effectuée : "12 × 60 kg", "12 reps" (poids du corps) ou "05:00" (cardio)
export const formatSet = (set) =>
  set.kind === 'cardio'
    ? formatDuration(set.duration_seconds)
    : set.weight
      ? `${set.reps} × ${formatWeight(set.weight)} ${set.weight_unit}`
      : `${set.reps} reps`
