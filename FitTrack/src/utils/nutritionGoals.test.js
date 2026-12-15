import { describe, expect, it } from 'vitest'
import {
  applyGoalChange,
  caloriesFromMacros,
  computeSplit,
  DEFAULT_GOALS,
  goalsFromProfile,
  goalsToProfile,
  progressPct
} from './nutritionGoals.js'

describe('objectifs nutritionnels', () => {
  it('calcule les calories des macros en 4/4/9', () => {
    expect(caloriesFromMacros({ proteinGoal: 150, carbsGoal: 250, fatsGoal: 70 })).toBe(150 * 4 + 250 * 4 + 70 * 9)
  })

  it('les objectifs par défaut restent inchangés', () => {
    expect(DEFAULT_GOALS).toEqual({ calorieGoal: 2700, proteinGoal: 120, carbsGoal: 400, fatsGoal: 70 })
  })

  it('modifier une macro recalcule les calories et la répartition', () => {
    const start = { calorieGoal: 2000, proteinGoal: 150, carbsGoal: 200, fatsGoal: 67 }
    const { goals, split } = applyGoalChange(start, 'proteinGoal', '180', computeSplit(start))
    expect(goals).toEqual({ calorieGoal: 180 * 4 + 200 * 4 + 67 * 9, proteinGoal: 180, carbsGoal: 200, fatsGoal: 67 })
    expect(split.proteinGoal + split.carbsGoal + split.fatsGoal).toBeCloseTo(1, 10)
  })

  it('modifier les calories répartit selon la répartition mémorisée sans la modifier', () => {
    const split = { proteinGoal: 0.3, carbsGoal: 0.4, fatsGoal: 0.3 }
    const result = applyGoalChange(DEFAULT_GOALS, 'calorieGoal', '2000', split)
    expect(result.goals).toEqual({ calorieGoal: 2000, proteinGoal: 150, carbsGoal: 200, fatsGoal: 67 })
    expect(result.split).toBe(split)
  })

  it('refuse les valeurs négatives ou non numériques (0)', () => {
    expect(applyGoalChange(DEFAULT_GOALS, 'fatsGoal', '-5', computeSplit(DEFAULT_GOALS)).goals.fatsGoal).toBe(0)
    expect(applyGoalChange(DEFAULT_GOALS, 'fatsGoal', 'abc', computeSplit(DEFAULT_GOALS)).goals.fatsGoal).toBe(0)
  })

  it('sauvegarde puis rechargement : mêmes objectifs, y compris un objectif à 0', () => {
    const goals = { calorieGoal: 1800, proteinGoal: 160, carbsGoal: 0, fatsGoal: 120 }
    const saved = goalsToProfile(goals)
    expect(saved).toEqual({ daily_calorie_goal: 1800, daily_protein_goal: 160, daily_carbs_goal: 0, daily_fats_goal: 120 })
    // Profil complet relu depuis Supabase : seules les 4 colonnes d'objectifs comptent
    expect(goalsFromProfile({ first_name: 'X', weight: 80, ...saved })).toEqual(goals)
  })

  it("la sauvegarde n'écrit que les objectifs, jamais le reste du profil", () => {
    expect(Object.keys(goalsToProfile(DEFAULT_GOALS)).sort()).toEqual(
      ['daily_calorie_goal', 'daily_carbs_goal', 'daily_fats_goal', 'daily_protein_goal']
    )
  })

  it('un profil sans objectifs reprend les valeurs par défaut', () => {
    expect(goalsFromProfile({ daily_calorie_goal: null })).toEqual(DEFAULT_GOALS)
    expect(goalsFromProfile(null)).toEqual(DEFAULT_GOALS)
    expect(goalsFromProfile({ daily_protein_goal: '140' }).proteinGoal).toBe(140)
  })

  it('la progression reste bornée, sans NaN avec un objectif à 0', () => {
    expect(progressPct(1350, 2700)).toBe(50)
    expect(progressPct(3000, 2700)).toBe(100)
    expect(progressPct(0, 0)).toBe(0)
  })
})
