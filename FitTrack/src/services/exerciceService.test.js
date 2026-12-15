import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __fake as fake } from '../config/supabase'
import * as exerciceService from './exerciceService.js'
import { completeSession, getCompletedSessions, getExercisePerformances, getStrengthSeries, saveSet, startSession } from './workoutSessionService.js'

vi.mock('../config/supabase', async () => {
  const { createFakeSupabase } = await import('../test/fakeSupabase.js')
  const fake = createFakeSupabase()
  return { supabase: fake.client, __fake: fake }
})

process.env.TZ = 'Europe/Paris'

const {
  addExercise,
  createProgram,
  getExerciseHistory,
  reorderDayExercises,
  suggestFromStrengthSeries,
  suggestWeightIncrease,
  updateExerciseSets,
  updateProgram
} = exerciceService

const USER = 'user-1'
const BENCH = 'Développé couché'
const PERFORMANCE_TABLES = ['exercise_history', 'workout_sessions', 'workout_session_sets', 'user_activity']
const performanceWrites = () =>
  fake.calls.filter((c) => PERFORMANCE_TABLES.includes(c.table) && c.op !== 'select')

const setNow = (iso) => vi.setSystemTime(new Date(iso))

// Séance terminée : `sets` = valeurs réellement validées pour le développé couché
async function completedSession(iso, sets, { complete = true } = {}) {
  setNow(iso)
  const day = { id: 'day-1', name: 'Push', exercises: [{ exercise_name: BENCH, sets: [{ reps: 10, weight: 60, weight_unit: 'kg' }] }] }
  const { session } = await startSession(USER, { id: 'p', name: 'P' }, day)
  for (const [n, values] of sets.entries()) await saveSet(session, session.plan.exercises[0], n + 1, 'done', values)
  if (!complete) return session
  setNow(new Date(new Date(iso).getTime() + 3600_000).toISOString())
  return completeSession(session)
}

const threeByTen = (weight, unit = 'kg') => Array.from({ length: 3 }, () => ({ reps: 10, weight, weight_unit: unit }))

beforeEach(() => {
  fake.reset()
  vi.useFakeTimers({ toFake: ['Date'] })
  setNow('2026-12-15T17:00:00Z')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('programmes : aucune performance créée', () => {
  it("ajouter un exercice au programme ne crée ni historique ni activité", async () => {
    await addExercise('day-1', BENCH, [
      { reps: 10, weight: 60, weight_unit: 'kg' },
      { reps: 8, weight: 65, weight_unit: 'kg' }
    ])
    expect(fake.rowsOf('day_exercises')).toHaveLength(1)
    expect(fake.rowsOf('exercise_sets')).toHaveLength(2)
    expect(performanceWrites()).toEqual([])
  })

  it('modifier un exercice et ses séries prévues ne crée aucune performance', async () => {
    const exercise = await addExercise('day-1', BENCH, [{ reps: 10, weight: 60, weight_unit: 'kg' }])
    const [planned] = fake.rowsOf('exercise_sets')
    // Modifier une série, en ajouter une, puis en retirer une
    await updateExerciseSets(exercise.id, [{ ...planned, reps: 12, weight: 70 }, { reps: 6, weight: 80, weight_unit: 'kg' }])
    const added = fake.rowsOf('exercise_sets').find((s) => s.reps === 6)
    await updateExerciseSets(exercise.id, [{ ...fake.rowsOf('exercise_sets')[0] }], [added.id])
    expect(fake.rowsOf('exercise_sets')).toHaveLength(1)
    expect(performanceWrites()).toEqual([])
  })

  it("créer, renommer un programme et réordonner ses exercices ne crée aucune performance", async () => {
    const program = await createProgram(USER, 'PPL')
    await updateProgram(program.id, 'PPL v2')
    await reorderDayExercises(['a', 'b'])
    expect(performanceWrites()).toEqual([])
  })

  it("le service n'expose plus d'écriture dans l'ancien historique", () => {
    expect(exerciceService.addExerciseHistory).toBeUndefined()
  })

  it('modifier le programme ensuite ne change pas les séances terminées', async () => {
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60))
    const before = JSON.stringify(await getCompletedSessions(USER))
    const exercise = await addExercise('day-1', BENCH, [{ reps: 5, weight: 100, weight_unit: 'kg' }])
    await updateExerciseSets(exercise.id, [{ ...fake.rowsOf('exercise_sets')[0], weight: 120 }])
    expect(JSON.stringify(await getCompletedSessions(USER))).toBe(before)
  })
})

describe('ancien historique', () => {
  const legacyRow = { id: 'old-1', user_id: USER, exercise_name: BENCH, weight: 80, weight_unit: 'kg', sets: 1, reps: 10, performed_at: '2026-06-01T10:00:00Z' }

  it('est conservé tel quel et reste lisible', async () => {
    fake.rowsOf('exercise_history').push({ ...legacyRow })
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60))
    expect(await getExerciseHistory(USER, BENCH)).toEqual([legacyRow])
    expect(fake.calls.filter((c) => c.table === 'exercise_history' && c.op !== 'select')).toEqual([])
  })

  it("n'alimente jamais les recommandations", async () => {
    for (let i = 0; i < 5; i++) fake.rowsOf('exercise_history').push({ ...legacyRow, id: `old-${i}` })
    expect(await suggestWeightIncrease(USER, BENCH)).toBeNull()
  })
})

describe('recommandations de progression', () => {
  it('exige trois séances terminées distinctes, pas trois séries', async () => {
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-03T17:00:00Z', [...threeByTen(60), ...threeByTen(60)])
    expect(await suggestWeightIncrease(USER, BENCH)).toBeNull()
  })

  it("n'utilise que les séances terminées, jamais une séance en cours", async () => {
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-03T17:00:00Z', threeByTen(60))
    // Troisième séance commencée mais non terminée : toujours pas assez de données
    await completedSession('2026-12-05T17:00:00Z', threeByTen(60), { complete: false })
    expect(await suggestWeightIncrease(USER, BENCH)).toBeNull()
  })

  it("ignore une séance en cours même si elle est plus lourde", async () => {
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-03T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-05T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-07T17:00:00Z', threeByTen(200), { complete: false })
    expect(await suggestWeightIncrease(USER, BENCH)).toMatchObject({ sessionsAnalyzed: 3, weight: 62.5, unit: 'kg', confidence: 'high' })
  })

  it('explique sur quelles performances repose la suggestion', async () => {
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-03T17:00:00Z', threeByTen(60))
    await completedSession('2026-12-05T17:00:00Z', [{ reps: 8, weight: 60, weight_unit: 'kg' }, ...threeByTen(60)])
    const suggestion = await suggestWeightIncrease(USER, BENCH)
    expect(suggestion.basis).toContain('3 séances terminées')
    expect(suggestion.basis).toContain('2 sur 3')
    expect(suggestion.basis).toContain('60 kg')
    expect(suggestion.successRate).toBeCloseTo(66.67, 1)
  })

  it('ne compare jamais kg et lbs', async () => {
    await completedSession('2026-12-01T17:00:00Z', threeByTen(60, 'kg'))
    await completedSession('2026-12-03T17:00:00Z', threeByTen(60, 'kg'))
    await completedSession('2026-12-05T17:00:00Z', threeByTen(135, 'lbs'))
    // Dernière séance en lbs : une seule séance dans cette unité, donc pas assez de données
    expect(await suggestWeightIncrease(USER, BENCH)).toBeNull()

    await completedSession('2026-12-07T17:00:00Z', threeByTen(135, 'lbs'))
    await completedSession('2026-12-09T17:00:00Z', threeByTen(135, 'lbs'))
    const suggestion = await suggestWeightIncrease(USER, BENCH)
    expect(suggestion).toMatchObject({ unit: 'lbs', weight: 137.5, sessionsAnalyzed: 3 })
    expect(suggestion.basis).toContain('2 séance(s) dans une autre unité')
  })

  it("ne traite pas le cardio comme un exercice de force", async () => {
    const cardio = (iso) => ({
      id: iso, status: 'completed', completed_at: iso, duration_seconds: 1800,
      workout_session_sets: [{ status: 'done', exercise_name: 'Vélo', kind: 'cardio', exercise_position: 0, set_number: 1, duration_seconds: 1800, reps: null, weight: null, weight_unit: null }]
    })
    const sessions = ['2026-12-01T10:00:00Z', '2026-12-02T10:00:00Z', '2026-12-03T10:00:00Z', '2026-12-04T10:00:00Z'].map(cardio)
    const series = getStrengthSeries(getExercisePerformances(sessions, 'Vélo'))
    expect(suggestFromStrengthSeries(series)).toBeNull()
  })

  it('reste prudente quand les séances sont difficiles', async () => {
    for (const day of ['01', '03', '05']) {
      await completedSession(`2026-12-${day}T17:00:00Z`, [{ reps: 6, weight: 80, weight_unit: 'kg' }])
    }
    expect(await suggestWeightIncrease(USER, BENCH)).toMatchObject({ weight: 77.5, confidence: 'low', successRate: 0 })
  })
})
