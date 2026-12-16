import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __fake as fake } from '../config/supabase'
import {
  abandonSession,
  buildSessionPlan,
  completeSession,
  deleteCompletedSession,
  getCompletedSessions,
  getExercisePerformances,
  getInProgressSession,
  getStrengthSeries,
  groupSessionSets,
  saveSet,
  SessionError,
  skipExercise,
  startSession,
  saveCompletedSessionChanges, updateCompletedSessionSets
} from './workoutSessionService.js'

vi.mock('../config/supabase', async () => {
  const { createFakeSupabase } = await import('../test/fakeSupabase.js')
  const fake = createFakeSupabase()
  return { supabase: fake.client, __fake: fake }
})

process.env.TZ = 'Europe/Paris'

const USER = 'user-1'
const program = { id: 'prog-1', name: 'Push Pull Legs' }
const makeDay = () => ({
  id: 'day-1',
  name: 'Push',
  exercises: [
    {
      exercise_name: 'Développé couché',
      sets: [
        { id: 's1', reps: 10, weight: 60, weight_unit: 'kg' },
        { id: 's2', reps: 8, weight: '62.5', weight_unit: 'kg' }
      ]
    },
    { exercise_name: 'Vélo', sets: [{ id: 's3', reps: 300, weight: null, weight_unit: 'sec' }] }
  ]
})

const setNow = (iso) => vi.setSystemTime(new Date(iso))
const sessionSets = () => fake.rowsOf('workout_session_sets')
const writesTo = (table) => fake.calls.filter((c) => c.table === table && c.op !== 'select')

async function start(day = makeDay()) {
  const { session } = await startSession(USER, program, day)
  return session
}

// Recharge la séance depuis la "base", comme après un rechargement de page
const reload = () => getInProgressSession(USER)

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

describe('démarrer une séance', () => {
  it('crée une séance en cours avec ses références', async () => {
    const session = await start()
    expect(session).toMatchObject({
      user_id: USER,
      status: 'in_progress',
      program_id: 'prog-1',
      program_day_id: 'day-1',
      completed_at: null,
      started_at: '2026-12-15T17:00:00.000Z'
    })
    expect(session.id).toBeTruthy()
  })

  it('copie les exercices et séries prévus, cardio en secondes', async () => {
    const session = await start()
    expect(session.plan).toEqual({
      program_name: 'Push Pull Legs',
      day_name: 'Push',
      exercises: [
        {
          position: 0,
          exercise_name: 'Développé couché',
          kind: 'strength',
          sets: [
            { set_number: 1, reps: 10, weight: 60, weight_unit: 'kg' },
            { set_number: 2, reps: 8, weight: 62.5, weight_unit: 'kg' }
          ]
        },
        { position: 1, exercise_name: 'Vélo', kind: 'cardio', sets: [{ set_number: 1, duration_seconds: 300 }] }
      ]
    })
  })

  it("n'enregistre aucune valeur prévue comme performance réelle", async () => {
    await start()
    expect(sessionSets()).toEqual([])
    expect(writesTo('exercise_history')).toEqual([])
    expect(writesTo('workout_session_sets')).toEqual([])
    expect(await getCompletedSessions(USER)).toEqual([])
  })

  it('la photographie ne change pas si le programme est modifié ensuite', async () => {
    const day = makeDay()
    await start(day)
    day.exercises[0].sets[0].weight = 100
    day.exercises.push({ exercise_name: 'Dips', sets: [] })
    const session = await reload()
    expect(session.plan.exercises).toHaveLength(2)
    expect(session.plan.exercises[0].sets[0].weight).toBe(60)
  })

  it("reprend la séance en cours au lieu d'en créer une seconde", async () => {
    const first = await start()
    const again = await startSession(USER, program, makeDay())
    expect(again.resumed).toBe(true)
    expect(again.session.id).toBe(first.id)
    expect(fake.rowsOf('workout_sessions')).toHaveLength(1)
  })

  it("récupère la séance concurrente si l'index unique refuse un second démarrage", async () => {
    const concurrent = { id: 'other-tab', user_id: USER, status: 'in_progress', plan: { exercises: [] }, started_at: '2026-12-15T16:59:00Z' }
    // Une autre séance est créée entre la vérification et l'insertion (double pression, autre onglet)
    fake.failNext('workout_sessions', 'insert', () => {
      fake.rowsOf('workout_sessions').push(concurrent)
      return { code: '23505', message: 'duplicate key value violates unique constraint' }
    })
    const result = await startSession(USER, program, makeDay())
    expect(result).toMatchObject({ resumed: true, session: { id: 'other-tab' } })
    expect(fake.rowsOf('workout_sessions')).toHaveLength(1)
  })

  it('refuse un jour sans exercice', async () => {
    await expect(startSession(USER, program, { id: 'd', name: 'Vide', exercises: [] }))
      .rejects.toMatchObject({ code: 'EMPTY_PLAN' })
    expect(fake.rowsOf('workout_sessions')).toEqual([])
  })
})

describe('saisir les séries', () => {
  it('une série validée enregistre les valeurs réellement saisies', async () => {
    const session = await start()
    const bench = session.plan.exercises[0]
    await saveSet(session, bench, 1, 'done', { reps: '9', weight: '62.5', weight_unit: 'kg' })
    expect(sessionSets()).toEqual([
      expect.objectContaining({
        session_id: session.id,
        user_id: USER,
        exercise_name: 'Développé couché',
        kind: 'strength',
        set_number: 1,
        status: 'done',
        reps: 9,
        weight: 62.5,
        weight_unit: 'kg',
        duration_seconds: null
      })
    ])
  })

  it('une série au poids du corps n’enregistre aucune charge', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 12, weight: '', weight_unit: 'kg' })
    expect(sessionSets()[0]).toMatchObject({ reps: 12, weight: null, weight_unit: null })
  })

  it('une série cardio enregistre une durée, jamais une charge', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[1], 1, 'done', { duration_seconds: 420, weight: 50, reps: 3 })
    expect(sessionSets()[0]).toMatchObject({ kind: 'cardio', duration_seconds: 420, reps: null, weight: null, weight_unit: null })
  })

  it('une série ignorée ne crée aucune performance', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 2, 'skipped', { reps: 8, weight: 62.5, weight_unit: 'kg' })
    expect(sessionSets()[0]).toMatchObject({ status: 'skipped', reps: null, weight: null, weight_unit: null, duration_seconds: null })
  })

  it('passer un exercice ignore les séries restantes et garde celles effectuées', async () => {
    let session = await start()
    const bench = session.plan.exercises[0]
    await saveSet(session, bench, 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    session = await reload()
    await skipExercise(session, bench, [1, 2])
    const rows = sessionSets().sort((a, b) => a.set_number - b.set_number)
    expect(rows.map((r) => [r.set_number, r.status, r.reps])).toEqual([[1, 'done', 10], [2, 'skipped', null]])
  })

  it('refuse des valeurs invalides sans rien écrire', async () => {
    const session = await start()
    const [bench, bike] = session.plan.exercises
    await expect(saveSet(session, bench, 1, 'done', { reps: 0, weight: 60 })).rejects.toBeInstanceOf(SessionError)
    await expect(saveSet(session, bench, 1, 'done', { reps: 2.5, weight: 60 })).rejects.toBeInstanceOf(SessionError)
    await expect(saveSet(session, bench, 1, 'done', { reps: 5, weight: -1 })).rejects.toBeInstanceOf(SessionError)
    await expect(saveSet(session, bike, 1, 'done', { duration_seconds: 0 })).rejects.toBeInstanceOf(SessionError)
    expect(sessionSets()).toEqual([])
  })

  it('valider deux fois la même série ne crée pas de doublon', async () => {
    const session = await start()
    const bench = session.plan.exercises[0]
    await saveSet(session, bench, 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    await saveSet(session, bench, 1, 'done', { reps: 11, weight: 60, weight_unit: 'kg' })
    expect(sessionSets()).toHaveLength(1)
    expect(sessionSets()[0].reps).toBe(11)
  })

  it('une erreur d’écriture ne crée aucune série', async () => {
    const session = await start()
    fake.failNext('workout_session_sets', 'upsert')
    await expect(saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10 })).rejects.toBeTruthy()
    expect(sessionSets()).toEqual([])
  })

  it('une séance interrompue après une série se reprend avec cette série', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    const resumed = await reload()
    expect(resumed.status).toBe('in_progress')
    expect(resumed.workout_session_sets).toHaveLength(1)
    expect(await getCompletedSessions(USER)).toEqual([])
  })
})

describe('terminer une séance', () => {
  it('une séance terminée apparaît avec ses données exactes et valide le streak', async () => {
    const session = await start()
    const [bench, bike] = session.plan.exercises
    await saveSet(session, bench, 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    await saveSet(session, bench, 2, 'skipped')
    await saveSet(session, bike, 1, 'done', { duration_seconds: 600 })
    setNow('2026-12-15T18:05:00Z')

    const completed = await completeSession(session)
    expect(completed).toMatchObject({ status: 'completed', completed_at: '2026-12-15T18:05:00.000Z', duration_seconds: 3900 })

    const [stored] = await getCompletedSessions(USER)
    expect(stored.id).toBe(session.id)
    expect(groupSessionSets(stored)).toEqual([
      { exercise_name: 'Développé couché', kind: 'strength', sets: [expect.objectContaining({ reps: 10, weight: 60, weight_unit: 'kg' })] },
      { exercise_name: 'Vélo', kind: 'cardio', sets: [expect.objectContaining({ duration_seconds: 600 })] }
    ])
    expect(await getInProgressSession(USER)).toBeNull()
    expect(fake.rowsOf('user_activity')).toEqual([
      expect.objectContaining({ user_id: USER, activity_date: '2026-12-15', has_workout: true })
    ])
  })

  it('une séance vide ne peut pas être terminée', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'skipped')
    await expect(completeSession(session)).rejects.toMatchObject({ code: 'EMPTY_SESSION' })
    expect((await reload()).status).toBe('in_progress')
    expect(writesTo('workout_sessions').filter((c) => c.op === 'update')).toEqual([])
    expect(fake.rowsOf('user_activity')).toEqual([])
  })

  it('une erreur d’enregistrement ne valide pas la séance et permet de réessayer', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    fake.failNext('workout_sessions', 'update', { message: 'network error' })

    await expect(completeSession(session)).rejects.toMatchObject({ message: 'network error' })
    const after = await reload()
    expect(after.status).toBe('in_progress')
    expect(after.workout_session_sets).toHaveLength(1)
    expect(await getCompletedSessions(USER)).toEqual([])
    expect(fake.rowsOf('user_activity')).toEqual([])

    await completeSession(session)
    expect(await getCompletedSessions(USER)).toHaveLength(1)
  })

  it('une erreur de lecture avant validation ne valide pas la séance', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10 })
    fake.failNext('workout_session_sets', 'select')
    await expect(completeSession(session)).rejects.toBeTruthy()
    expect((await reload()).status).toBe('in_progress')
  })

  it('une validation répétée ou simultanée ne crée pas de doublon', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    const [a, b] = await Promise.all([completeSession(session), completeSession(session)])
    const c = await completeSession(session)
    expect([a.id, b.id, c.id]).toEqual([session.id, session.id, session.id])
    expect(fake.rowsOf('workout_sessions')).toHaveLength(1)
    expect(sessionSets()).toHaveLength(1)
    expect(fake.rowsOf('user_activity')).toHaveLength(1)
  })

  it('abandonner supprime la séance en cours sans rien ajouter à l’historique', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10 })
    await abandonSession(session.id)
    expect(fake.rowsOf('workout_sessions')).toEqual([])
    expect(sessionSets()).toEqual([])
    expect(await getCompletedSessions(USER)).toEqual([])
    expect(fake.rowsOf('user_activity')).toEqual([])
  })

  it('abandonner ne supprime jamais une séance terminée', async () => {
    const session = await start()
    await saveSet(session, session.plan.exercises[0], 1, 'done', { reps: 10 })
    await completeSession(session)
    await abandonSession(session.id)
    expect(await getCompletedSessions(USER)).toHaveLength(1)
  })
})

describe('historique', () => {
  async function completedSession(iso, sets) {
    setNow(iso)
    const session = await start()
    const bench = session.plan.exercises[0]
    for (const [n, values] of sets.entries()) await saveSet(session, bench, n + 1, 'done', values)
    setNow(new Date(new Date(iso).getTime() + 3600_000).toISOString())
    return completeSession(session)
  }

  it('regroupe les séries par séance distincte, de la plus récente à la plus ancienne', async () => {
    await completedSession('2026-12-01T17:00:00Z', [{ reps: 10, weight: 50, weight_unit: 'kg' }])
    await completedSession('2026-12-08T17:00:00Z', [{ reps: 10, weight: 55, weight_unit: 'kg' }, { reps: 9, weight: 55, weight_unit: 'kg' }])
    await completedSession('2026-12-05T17:00:00Z', [{ reps: 8, weight: 52.5, weight_unit: 'kg' }])

    const perfs = getExercisePerformances(await getCompletedSessions(USER), 'Développé couché')
    expect(perfs.map((p) => [p.completedAt.slice(0, 10), p.sets.length])).toEqual([
      ['2026-12-08', 2], ['2026-12-05', 1], ['2026-12-01', 1]
    ])
    expect(new Set(perfs.map((p) => p.sessionId)).size).toBe(3)
  })

  it('exclut une séance en cours des performances', async () => {
    await completedSession('2026-12-01T17:00:00Z', [{ reps: 10, weight: 50, weight_unit: 'kg' }])
    const ongoing = await start()
    await saveSet(ongoing, ongoing.plan.exercises[0], 1, 'done', { reps: 10, weight: 200, weight_unit: 'kg' })

    const fromQuery = getExercisePerformances(await getCompletedSessions(USER), 'Développé couché')
    expect(fromQuery.flatMap((p) => p.sets.map((s) => s.weight))).toEqual([50])
    // Même si une séance en cours était passée par erreur, elle est filtrée
    const withOngoing = getExercisePerformances([await reload(), ...(await getCompletedSessions(USER))], 'Développé couché')
    expect(withOngoing).toHaveLength(1)
  })

  it('ne compare jamais kg et lbs : seule l’unité la plus récente est retenue', () => {
    const perf = (date, unit, weight) => ({
      completedAt: date,
      sets: [{ kind: 'strength', reps: 10, weight, weight_unit: unit }]
    })
    const series = getStrengthSeries([
      perf('2026-12-10T10:00:00Z', 'lbs', 135),
      perf('2026-12-08T10:00:00Z', 'kg', 60),
      perf('2026-12-06T10:00:00Z', 'lbs', 130)
    ])
    expect(series.unit).toBe('lbs')
    expect(series.sessions.map((s) => s.topWeight)).toEqual([135, 130])
    expect(series.excludedSessions).toBe(1)
  })

  it('ne traite pas le cardio comme de la force', () => {
    const series = getStrengthSeries([
      { completedAt: '2026-12-10T10:00:00Z', sets: [{ kind: 'cardio', duration_seconds: 900, reps: null, weight: null }] }
    ])
    expect(series).toEqual({ unit: null, sessions: [], excludedSessions: 0 })
  })

  it('photographie : un exercice sans série prévue est copié sans série inventée', () => {
    const plan = buildSessionPlan(program, { id: 'd', name: 'Legs', exercises: [{ exercise_name: 'Squat', sets: [] }] })
    expect(plan.exercises[0]).toEqual({ position: 0, exercise_name: 'Squat', kind: 'strength', sets: [] })
  })
})

describe('séance terminée : correction et suppression', () => {
  async function completed() {
    const session = await start()
    const [bench, bike] = session.plan.exercises
    await saveSet(session, bench, 1, 'done', { reps: 10, weight: 60, weight_unit: 'kg' })
    await saveSet(session, bench, 2, 'skipped')
    await saveSet(session, bike, 1, 'done', { duration_seconds: 300 })
    return completeSession(session)
  }
  const doneSet = (session, name) => session.workout_session_sets.find((s) => s.exercise_name === name && s.status === 'done')

  it('corrige charge, unité, répétitions et durée sans toucher à la séance', async () => {
    const session = await completed()
    const before = fake.rowsOf('workout_sessions')[0]
    const bench = doneSet(session, 'Développé couché')
    const bike = doneSet(session, 'Vélo')
    const updated = await updateCompletedSessionSets(session, [
      { set: bench, values: { reps: '12', weight: '135', weight_unit: 'lbs' } },
      { set: bike, values: { duration_seconds: 420 } }
    ])
    expect(updated).toHaveLength(2)
    expect(sessionSets().find((s) => s.id === bench.id)).toMatchObject({ reps: 12, weight: 135, weight_unit: 'lbs', status: 'done' })
    expect(sessionSets().find((s) => s.id === bike.id)).toMatchObject({ duration_seconds: 420, reps: null, weight: null })
    expect(fake.rowsOf('workout_sessions')[0]).toEqual(before) // statut, dates et durée inchangés
    expect(writesTo('workout_sessions')).toHaveLength(2) // démarrage et fin de séance uniquement
  })

  it('charge vidée : la série devient au poids du corps (ni charge ni unité)', async () => {
    const session = await completed()
    const bench = doneSet(session, 'Développé couché')
    await updateCompletedSessionSets(session, [{ set: bench, values: { reps: 15, weight: '', weight_unit: 'kg' } }])
    expect(sessionSets().find((s) => s.id === bench.id)).toMatchObject({ reps: 15, weight: null, weight_unit: null })
  })

  it("une valeur invalide bloque tout avant la première écriture", async () => {
    const session = await completed()
    const writes = writesTo('workout_session_sets').length
    await expect(updateCompletedSessionSets(session, [
      { set: doneSet(session, 'Développé couché'), values: { reps: 11, weight: 60, weight_unit: 'kg' } },
      { set: doneSet(session, 'Vélo'), values: { duration_seconds: 0 } }
    ])).rejects.toBeInstanceOf(SessionError)
    expect(writesTo('workout_session_sets')).toHaveLength(writes)
    expect(doneSet({ workout_session_sets: sessionSets() }, 'Développé couché').reps).toBe(10)
  })

  it('série non modifiable (RLS sans la migration) : message explicite, pas un succès silencieux', async () => {
    const session = await completed()
    const ghost = { ...doneSet(session, 'Développé couché'), id: 'absente' }
    const error = await updateCompletedSessionSets(session, [{ set: ghost, values: { reps: 5 } }]).catch((e) => e)
    expect(error).toBeInstanceOf(SessionError)
    expect(error.code).toBe('EDIT_NOT_ALLOWED')
    expect(error.message).toMatch(/workout_session_sets_edit_completed/)
  })

  it('ajoute une série et un exercice oubliés, sans toucher à la séance', async () => {
    const session = await completed()
    const before = fake.rowsOf('workout_sessions')[0]
    const bench = doneSet(session, 'Développé couché')
    await saveCompletedSessionChanges(session, {
      additions: [
        { exercise: { position: bench.exercise_position, exercise_name: 'Développé couché', kind: 'strength' }, setNumber: 3, values: { reps: 8, weight: 60, weight_unit: 'kg' } },
        { exercise: { position: 5, exercise_name: 'Tractions', kind: 'strength' }, setNumber: 1, values: { reps: 6 } }
      ]
    })
    expect(sessionSets().filter((s) => s.status === 'done')).toHaveLength(4)
    expect(sessionSets().find((s) => s.exercise_name === 'Tractions')).toMatchObject({ exercise_position: 5, reps: 6, weight: null })
    expect(fake.rowsOf('workout_sessions')[0]).toEqual(before)
  })

  it('supprime une série effectuée', async () => {
    const session = await completed()
    const bench = doneSet(session, 'Développé couché')
    await saveCompletedSessionChanges(session, { removedIds: [bench.id] })
    expect(sessionSets().find((s) => s.id === bench.id)).toBeUndefined()
    expect(sessionSets().filter((s) => s.status === 'done')).toHaveLength(1)
  })

  it('refuse de supprimer toutes les séries effectuées', async () => {
    const session = await completed()
    const writes = writesTo('workout_session_sets').length
    const error = await saveCompletedSessionChanges(session, {
      removedIds: session.workout_session_sets.filter((s) => s.status === 'done').map((s) => s.id)
    }).catch((e) => e)
    expect(error.code).toBe('EMPTY_SESSION')
    expect(writesTo('workout_session_sets')).toHaveLength(writes)
  })

  it('une série ajoutée invalide bloque tout avant la première écriture', async () => {
    const session = await completed()
    const writes = writesTo('workout_session_sets').length
    await expect(saveCompletedSessionChanges(session, {
      additions: [{ exercise: { position: 5, exercise_name: 'Tractions', kind: 'strength' }, setNumber: 1, values: { reps: 0 } }]
    })).rejects.toBeInstanceOf(SessionError)
    expect(writesTo('workout_session_sets')).toHaveLength(writes)
  })

  it('suppression refusée par la RLS : message explicite', async () => {
    const session = await completed()
    const error = await saveCompletedSessionChanges(session, { removedIds: ['absente'] }).catch((e) => e)
    expect(error.code).toBe('EDIT_NOT_ALLOWED')
    expect(error.message).toMatch(/workout_session_sets_edit_structure/)
  })

  it('supprime la séance terminée et toutes ses séries', async () => {
    const session = await completed()
    await deleteCompletedSession(session.id)
    expect(fake.rowsOf('workout_sessions')).toHaveLength(0)
    expect(sessionSets()).toHaveLength(0)
    expect(await getCompletedSessions(USER)).toEqual([])
  })

  it('ne supprime jamais une séance en cours par ce biais', async () => {
    const session = await start()
    const error = await deleteCompletedSession(session.id).catch((e) => e)
    expect(error).toBeInstanceOf(SessionError)
    expect(error.code).toBe('NOT_FOUND')
    expect(fake.rowsOf('workout_sessions')).toHaveLength(1)
  })
})
