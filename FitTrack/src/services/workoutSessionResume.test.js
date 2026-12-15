import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __fake as fake } from '../config/supabase'
import { deleteProgram, suggestFromStrengthSeries } from './exerciceService.js'
import {
  abandonSession,
  classifySessionError,
  completeSession,
  getCompletedSessions,
  getExercisePerformances,
  getInProgressSession,
  getSessionErrorMessage,
  getStrengthSeries,
  saveSet,
  SessionError,
  startSession
} from './workoutSessionService.js'
import { clearSessionDrafts, loadSessionDrafts, saveSessionDrafts } from '../utils/sessionDrafts.js'

vi.mock('../config/supabase', async () => {
  const { createFakeSupabase } = await import('../test/fakeSupabase.js')
  const fake = createFakeSupabase()
  return { supabase: fake.client, __fake: fake }
})

const USER = 'user-1'
const BENCH = 'Développé couché'

// Programme réellement présent en base (tables simulées), puis supprimable via deleteProgram
function seedProgram() {
  fake.rowsOf('workout_programs').push({ id: 'prog-1', user_id: USER, name: 'PPL', is_active: true })
  fake.rowsOf('program_days').push({ id: 'day-1', program_id: 'prog-1', day_of_week: 0, name: 'Push' })
  return {
    program: { id: 'prog-1', name: 'PPL' },
    day: {
      id: 'day-1',
      name: 'Push',
      exercises: [
        { exercise_name: BENCH, sets: [{ reps: 10, weight: 60, weight_unit: 'kg' }, { reps: 10, weight: 60, weight_unit: 'kg' }] },
        { exercise_name: 'Vélo', sets: [{ reps: 600, weight: null, weight_unit: 'sec' }] }
      ]
    }
  }
}

// Stockage local simulé (localStorage n'existe pas sous Node)
const memoryStorage = () => {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    map
  }
}

beforeEach(() => {
  fake.reset()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T17:00:00Z'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('séance en cours indépendante du programme', () => {
  it('se retrouve sans aucun programme sélectionné ni existant', async () => {
    const { program, day } = seedProgram()
    const { session } = await startSession(USER, program, day)
    fake.tables.workout_programs = []
    fake.tables.program_days = []

    const found = await getInProgressSession(USER)
    expect(found.id).toBe(session.id)
    expect(found.plan.day_name).toBe('Push')
  })

  it('se reprend après suppression du programme, avec ses séries validées, puis se termine', async () => {
    const { program, day } = seedProgram()
    const { session } = await startSession(USER, program, day)
    const [bench] = session.plan.exercises
    await saveSet(session, bench, 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })

    await deleteProgram('prog-1')
    expect(fake.rowsOf('workout_programs')).toEqual([])
    expect(fake.rowsOf('program_days')).toEqual([])

    // Reprise uniquement à partir de la photographie et des séries enregistrées
    const resumed = await getInProgressSession(USER)
    expect(resumed.plan).toEqual(session.plan)
    expect(resumed.workout_session_sets).toEqual([
      expect.objectContaining({ exercise_name: BENCH, set_number: 1, status: 'done', reps: 10, weight: 60 })
    ])

    await saveSet(resumed, resumed.plan.exercises[0], 2, 'done', { reps: 9, weight: 60, weight_unit: 'kg' })
    vi.setSystemTime(new Date('2026-12-15T18:00:00Z'))
    const completed = await completeSession(resumed)
    expect(completed).toMatchObject({ status: 'completed', duration_seconds: 3600 })

    const [stored] = await getCompletedSessions(USER)
    expect(stored.plan).toEqual(session.plan)
    expect(stored.workout_session_sets.map((s) => [s.set_number, s.reps])).toEqual([[1, 10], [2, 9]])
  })

  it("s'abandonne après suppression du programme, sans toucher aux autres données", async () => {
    const { program, day } = seedProgram()
    // Une séance déjà terminée auparavant
    const { session: older } = await startSession(USER, program, day)
    await saveSet(older, older.plan.exercises[0], 1, 'done', { reps: 10, weight: 55, weight_unit: 'kg' })
    await completeSession(older)

    const { session } = await startSession(USER, program, day)
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    await deleteProgram('prog-1')

    const resumed = await getInProgressSession(USER)
    await abandonSession(resumed.id)

    expect(await getInProgressSession(USER)).toBeNull()
    const completed = await getCompletedSessions(USER)
    expect(completed.map((s) => s.id)).toEqual([older.id])
    expect(completed[0].workout_session_sets).toEqual([expect.objectContaining({ weight: 55 })])
  })

  it("n'autorise jamais une seconde séance en cours, même depuis un autre programme", async () => {
    const { program, day } = seedProgram()
    const { session } = await startSession(USER, program, day)
    await deleteProgram('prog-1')

    const other = await startSession(USER, { id: 'prog-2', name: 'Full body' }, {
      id: 'day-9', name: 'Full', exercises: [{ exercise_name: 'Squat', sets: [{ reps: 5, weight: 100, weight_unit: 'kg' }] }]
    })
    expect(other).toMatchObject({ resumed: true, session: { id: session.id } })
    expect(other.session.plan.day_name).toBe('Push')
    expect(fake.rowsOf('workout_sessions').filter((s) => s.status === 'in_progress')).toHaveLength(1)
  })

  it("une erreur de lecture est remontée, jamais transformée en « aucune séance »", async () => {
    fake.failNext('workout_sessions', 'select', { code: 'PGRST205', message: "Could not find the table 'public.workout_sessions' in the schema cache" })
    await expect(getInProgressSession(USER)).rejects.toMatchObject({ code: 'PGRST205' })
  })

  it("un démarrage qui échoue ne crée aucune séance", async () => {
    const { program, day } = seedProgram()
    fake.failNext('workout_sessions', 'insert', { message: 'TypeError: Failed to fetch', code: '' })
    await expect(startSession(USER, program, day)).rejects.toBeTruthy()
    expect(fake.rowsOf('workout_sessions')).toEqual([])
  })
})

describe('valeurs provisoires', () => {
  it('sont restaurées après un rechargement, par séance', () => {
    const storage = memoryStorage()
    const state = { drafts: { '0:2': { reps: '8', weight: '62.5', weight_unit: 'kg' } }, displayCount: { 0: 3 } }
    saveSessionDrafts('session-a', state, storage)
    expect(loadSessionDrafts('session-a', storage)).toEqual(state)
    expect(loadSessionDrafts('session-b', storage)).toEqual({ drafts: {}, displayCount: {} })
  })

  it('sont effacées une fois vides ou à la fin de la séance', () => {
    const storage = memoryStorage()
    saveSessionDrafts('s', { drafts: { '0:1': { reps: '5' } }, displayCount: {} }, storage)
    saveSessionDrafts('s', { drafts: {}, displayCount: {} }, storage)
    expect(storage.map.size).toBe(0)
    saveSessionDrafts('s', { drafts: { '0:1': { reps: '5' } }, displayCount: {} }, storage)
    clearSessionDrafts('s', storage)
    expect(storage.map.size).toBe(0)
  })

  it('résistent à un stockage indisponible ou corrompu', () => {
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('quota') }, removeItem: () => { throw new Error('denied') } }
    expect(loadSessionDrafts('s', broken)).toEqual({ drafts: {}, displayCount: {} })
    expect(() => saveSessionDrafts('s', { drafts: { a: 1 }, displayCount: {} }, broken)).not.toThrow()
    const corrupted = memoryStorage()
    corrupted.setItem('fittrack_session_drafts:s', '{pas du json')
    expect(loadSessionDrafts('s', corrupted)).toEqual({ drafts: {}, displayCount: {} })
  })

  it("n'atteignent jamais Supabase, les statistiques ni les recommandations", async () => {
    const storage = memoryStorage()
    const { program, day } = seedProgram()
    const { session } = await startSession(USER, program, day)
    const bench = session.plan.exercises[0]
    await saveSet(session, bench, 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    // Saisie provisoire lourde sur la série 2, jamais validée
    saveSessionDrafts(session.id, { drafts: { '0:2': { reps: '12', weight: '200', weight_unit: 'kg' } }, displayCount: {} }, storage)
    const callsBefore = fake.calls.length

    await completeSession(session)
    const writes = fake.calls.slice(callsBefore).filter((c) => c.op !== 'select')
    expect(JSON.stringify(writes)).not.toContain('200')

    const perfs = getExercisePerformances(await getCompletedSessions(USER), BENCH)
    expect(perfs.flatMap((p) => p.sets.map((s) => s.weight))).toEqual([60])
    const series = getStrengthSeries(perfs)
    expect(series.sessions.map((s) => s.topWeight)).toEqual([60])
    expect(suggestFromStrengthSeries(series)).toBeNull() // une seule séance : pas de recommandation
  })
})

describe('classification des erreurs', () => {
  it('reconnaît une migration non appliquée', () => {
    for (const code of ['PGRST205', '42P01', 'PGRST202', '42883']) {
      expect(classifySessionError({ code, message: 'missing' })).toBe('migration')
    }
    expect(getSessionErrorMessage({ code: 'PGRST205' })).toMatch(/pas encore configuré dans Supabase/)
  })

  it('distingue une coupure réseau d’une migration manquante', () => {
    const network = { message: 'TypeError: Failed to fetch', details: '', hint: '', code: '' }
    expect(classifySessionError(network)).toBe('network')
    expect(getSessionErrorMessage(network)).toMatch(/connexion/i)
    expect(getSessionErrorMessage(network)).not.toMatch(/Supabase/)
    expect(classifySessionError({ message: 'AbortError: The operation was aborted', code: '' })).toBe('network')
  })

  it('reconnaît une erreur d’autorisation ou de RLS', () => {
    expect(classifySessionError({ code: '42501', message: 'new row violates row-level security policy' })).toBe('permission')
    expect(classifySessionError({ code: 'PGRST301', message: 'JWT expired' })).toBe('permission')
    expect(getSessionErrorMessage({ code: '42501' })).toMatch(/Accès refusé/)
  })

  it('garde un message générique pour une erreur inattendue et le message métier pour une validation', () => {
    expect(classifySessionError({ code: '23514', message: 'check violation' })).toBe('unknown')
    expect(classifySessionError(undefined)).toBe('unknown')
    expect(getSessionErrorMessage(new SessionError('EMPTY_SESSION', 'Valide au moins une série.'))).toBe('Valide au moins une série.')
  })
})
