// Objectifs proposés à l'onboarding et dans la fiche profil (source unique)
export const FITNESS_GOALS = [
  { value: 'lose_weight', label: 'Perte de poids' },
  { value: 'gain_muscle', label: 'Prise de masse' },
  { value: 'maintain', label: 'Maintien' },
  { value: 'recomp', label: 'Recomposition' }
]

// Valeurs d'anciens profils : affichées telles quelles, jamais converties
const LEGACY_LABELS = { get_fit: 'Remise en forme' }

export const getFitnessGoalLabel = (value) =>
  FITNESS_GOALS.find((g) => g.value === value)?.label ?? LEGACY_LABELS[value] ?? value ?? ''

// Options du sélecteur : un objectif hors liste (ancien ou inconnu) reste sélectionnable
export const getFitnessGoalOptions = (current) =>
  !current || FITNESS_GOALS.some((g) => g.value === current)
    ? FITNESS_GOALS
    : [...FITNESS_GOALS, { value: current, label: getFitnessGoalLabel(current) }]
