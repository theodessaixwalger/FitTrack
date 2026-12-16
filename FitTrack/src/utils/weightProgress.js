// Poids corporel : validation de saisie et lecture d'une variation selon l'objectif.
// Le poids est stocké en kg (user_profiles.current_weight, weight_progress.weight).

export const MIN_BODY_WEIGHT_KG = 30
export const MAX_BODY_WEIGHT_KG = 300
export const KG_PER_LB = 0.45359237
export const MAINTAIN_TOLERANCE_KG = 1

const round2 = (n) => Math.round(n * 100) / 100

// Renvoie { kg } si la saisie est valide, sinon { error } (message affichable)
export function validateBodyWeight(value, unit = 'kg') {
  const raw = typeof value === 'string' ? value.trim().replace(',', '.') : value
  const n = raw === '' || raw === null || raw === undefined ? NaN : Number(raw)
  if (!Number.isFinite(n)) return { error: 'Saisis un poids sous forme de nombre.' }
  if (n <= 0) return { error: 'Le poids doit être supérieur à zéro.' }
  const kg = unit === 'lb' ? n * KG_PER_LB : n
  if (kg < MIN_BODY_WEIGHT_KG || kg > MAX_BODY_WEIGHT_KG) {
    return {
      error: unit === 'lb'
        ? `Le poids doit être compris entre ${Math.ceil(MIN_BODY_WEIGHT_KG / KG_PER_LB)} et ${Math.floor(MAX_BODY_WEIGHT_KG / KG_PER_LB)} lb.`
        : `Le poids doit être compris entre ${MIN_BODY_WEIGHT_KG} et ${MAX_BODY_WEIGHT_KG} kg.`
    }
  }
  return { kg: round2(kg) }
}

// Deux poids égaux au centième près (évite 70.1 - 70 = 0.0999…)
export const isSameWeight = (a, b) => round2(Number(a)) === round2(Number(b))

// tone : 'aligned' (dans le sens de l'objectif), 'opposite', 'stable' ou 'neutral'.
// Une variation de poids ne dit rien de la composition corporelle : aucun jugement au-delà du sens.
export function interpretWeightChange(change, goal) {
  const delta = round2(Number(change) || 0)
  const direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'
  if (direction === 'flat') return { direction, tone: 'stable', label: 'Stable' }

  if (goal === 'lose_weight') {
    return direction === 'down'
      ? { direction, tone: 'aligned', label: "Baisse, dans le sens de l'objectif" }
      : { direction, tone: 'opposite', label: "Hausse, à l'opposé de l'objectif" }
  }
  if (goal === 'gain_muscle') {
    return direction === 'up'
      ? { direction, tone: 'aligned', label: "Prise de poids, dans le sens de l'objectif" }
      : { direction, tone: 'opposite', label: "Perte de poids, à l'opposé de l'objectif" }
  }
  if (goal === 'maintain' && Math.abs(delta) <= MAINTAIN_TOLERANCE_KG) {
    return { direction, tone: 'stable', label: 'Stable' }
  }
  // maintain hors tolérance, recomp, get_fit, objectif absent ou inconnu
  return { direction, tone: 'neutral', label: direction === 'up' ? 'Hausse' : 'Baisse' }
}
