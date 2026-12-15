// Objectifs nutritionnels : liaison calories ↔ macros (4/4/9) et lecture/écriture du profil

export const DEFAULT_GOALS = Object.freeze({ calorieGoal: 2700, proteinGoal: 120, carbsGoal: 400, fatsGoal: 70 })

// kcal par gramme
export const KCAL_PER_G = { proteinGoal: 4, carbsGoal: 4, fatsGoal: 9 }
// Répartition par défaut (en % des calories) si aucune macro n'est définie
export const DEFAULT_SPLIT = { proteinGoal: 0.3, carbsGoal: 0.4, fatsGoal: 0.3 }

export const caloriesFromMacros = (g) =>
  Math.round(
    (g.proteinGoal || 0) * KCAL_PER_G.proteinGoal +
    (g.carbsGoal || 0) * KCAL_PER_G.carbsGoal +
    (g.fatsGoal || 0) * KCAL_PER_G.fatsGoal
  )

// Part de chaque macro dans le total calorique
export const computeSplit = (g) => {
  const total = caloriesFromMacros(g)
  if (total <= 0) return DEFAULT_SPLIT
  return {
    proteinGoal: ((g.proteinGoal || 0) * KCAL_PER_G.proteinGoal) / total,
    carbsGoal: ((g.carbsGoal || 0) * KCAL_PER_G.carbsGoal) / total,
    fatsGoal: ((g.fatsGoal || 0) * KCAL_PER_G.fatsGoal) / total
  }
}

// Calories saisies → macros réparties selon `split` ; macro saisie → calories recalculées.
// Renvoie { goals, split } (la répartition ne change que si une macro est modifiée).
export function applyGoalChange(goals, field, value, split) {
  const numValue = Math.max(0, parseInt(value) || 0)
  if (field === 'calorieGoal') {
    return {
      split,
      goals: {
        ...goals,
        calorieGoal: numValue,
        proteinGoal: Math.round((numValue * split.proteinGoal) / KCAL_PER_G.proteinGoal),
        carbsGoal: Math.round((numValue * split.carbsGoal) / KCAL_PER_G.carbsGoal),
        fatsGoal: Math.round((numValue * split.fatsGoal) / KCAL_PER_G.fatsGoal)
      }
    }
  }
  const next = { ...goals, [field]: numValue }
  next.calorieGoal = caloriesFromMacros(next)
  return { goals: next, split: computeSplit(next) }
}

// Profil Supabase → objectifs. `??` et non `||` : un objectif à 0 reste 0 au rechargement.
const goalOrDefault = (value, fallback) => {
  const n = Number(value)
  return value === null || value === undefined || !Number.isFinite(n) || n < 0 ? fallback : n
}

export const goalsFromProfile = (profile) => ({
  calorieGoal: goalOrDefault(profile?.daily_calorie_goal, DEFAULT_GOALS.calorieGoal),
  proteinGoal: goalOrDefault(profile?.daily_protein_goal, DEFAULT_GOALS.proteinGoal),
  carbsGoal: goalOrDefault(profile?.daily_carbs_goal, DEFAULT_GOALS.carbsGoal),
  fatsGoal: goalOrDefault(profile?.daily_fats_goal, DEFAULT_GOALS.fatsGoal)
})

// Objectifs → colonnes du profil (uniquement les 4 objectifs : le reste du profil n'est pas touché)
export const goalsToProfile = (goals) => ({
  daily_calorie_goal: goals.calorieGoal,
  daily_protein_goal: goals.proteinGoal,
  daily_carbs_goal: goals.carbsGoal,
  daily_fats_goal: goals.fatsGoal
})

// Progression bornée ; un objectif à 0 ne produit ni NaN ni Infinity
export const progressPct = (value, goal) => (goal > 0 ? Math.min((value / goal) * 100, 100) : 0)
