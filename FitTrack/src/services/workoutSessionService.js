import { supabase } from '../config/supabase'
import { logActivity } from './streakService'

// Programme = ce qui est prévu (workout_programs, day_exercises, exercise_sets).
// Séance = ce qui a réellement été fait (workout_sessions, workout_session_sets).
// Seules les séances terminées alimentent l'historique et les recommandations.

const SESSION_SELECT = '*, workout_session_sets(*)'
const SET_CONFLICT_KEY = 'session_id,exercise_position,set_number'

export class SessionError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

// ========== Erreurs ==========

const MIGRATION_CODES = ['PGRST205', '42P01', 'PGRST202', '42883'] // table ou fonction SQL absente
const PERMISSION_CODES = ['42501', 'PGRST301', 'PGRST302', 'PGRST303'] // RLS, JWT absent ou expiré

// 'validation' | 'migration' | 'permission' | 'network' | 'unknown'
export function classifySessionError(error) {
  if (error instanceof SessionError) return 'validation'
  const code = String(error?.code ?? '')
  if (MIGRATION_CODES.includes(code)) return 'migration'
  if (PERMISSION_CODES.includes(code)) return 'permission'
  // postgrest-js transforme un fetch échoué en { message: 'TypeError: Failed to fetch', code: '' }
  if (/^(TypeError|FetchError|AbortError)\b/.test(String(error?.message ?? ''))) return 'network'
  return 'unknown'
}

const ERROR_MESSAGES = {
  migration: "Le suivi des séances n'est pas encore configuré dans Supabase : la migration « workout_sessions » doit être appliquée.",
  permission: "Accès refusé par Supabase. Reconnecte-toi puis réessaie.",
  network: 'Connexion impossible. Vérifie ta connexion internet puis réessaie.',
  unknown: 'Une erreur inattendue est survenue. Réessaie dans un instant.'
}

export const getSessionErrorMessage = (error) =>
  error instanceof SessionError ? error.message : ERROR_MESSAGES[classifySessionError(error)]

// Dans les programmes, un exercice cardio est marqué par weight_unit = 'sec' (durée dans reps)
export const isCardioUnit = (unit) => unit === 'sec'

const toNumberOrNull = (value) =>
  value === '' || value === null || value === undefined || Number.isNaN(Number(value)) ? null : Number(value)

const toPositiveIntOrNull = (value) => {
  const n = toNumberOrNull(value)
  return n !== null && Number.isInteger(n) && n > 0 ? n : null
}

// ========== Photographie du programme ==========

// Copie figée des exercices et séries prévus : modifier le programme ensuite ne change pas la séance
export function buildSessionPlan(program, day) {
  return {
    program_name: program?.name ?? null,
    day_name: day?.name ?? null,
    exercises: (day?.exercises ?? []).map((exercise, position) => {
      const sets = Array.isArray(exercise.sets) ? exercise.sets : []
      const kind = sets.some((s) => isCardioUnit(s.weight_unit)) ? 'cardio' : 'strength'
      return {
        position,
        exercise_name: exercise.exercise_name,
        kind,
        sets: sets.map((s, i) =>
          kind === 'cardio'
            ? { set_number: i + 1, duration_seconds: toPositiveIntOrNull(s.reps) }
            : {
                set_number: i + 1,
                reps: toPositiveIntOrNull(s.reps),
                weight: toNumberOrNull(s.weight),
                weight_unit: s.weight_unit === 'lbs' ? 'lbs' : 'kg'
              }
        )
      }
    })
  }
}

// ========== Séance en cours ==========

export async function getInProgressSession(userId) {
  const { data, error } = await supabase
    .from('workout_sessions')
    .select(SESSION_SELECT)
    .eq('user_id', userId)
    .eq('status', 'in_progress')
    .maybeSingle()
  if (error) throw error
  return data
}

// Démarre une séance, ou renvoie celle déjà en cours (une seule à la fois)
export async function startSession(userId, program, day) {
  const existing = await getInProgressSession(userId)
  if (existing) return { session: existing, resumed: true }

  const plan = buildSessionPlan(program, day)
  if (plan.exercises.length === 0) {
    throw new SessionError('EMPTY_PLAN', 'Ce jour ne contient aucun exercice.')
  }

  const { data, error } = await supabase
    .from('workout_sessions')
    .insert({
      user_id: userId,
      status: 'in_progress',
      program_id: program?.id != null ? String(program.id) : null,
      program_day_id: day?.id != null ? String(day.id) : null,
      plan
    })
    .select(SESSION_SELECT)
    .single()

  if (error) {
    // Index unique : une autre séance a été démarrée entre-temps (double pression, autre onglet)
    if (error.code === '23505') {
      const concurrent = await getInProgressSession(userId)
      if (concurrent) return { session: concurrent, resumed: true }
    }
    throw error
  }
  return { session: data, resumed: false }
}

// Ligne de série à enregistrer ; les valeurs prévues ne sont jamais copiées ici
export function buildSetRow(session, exercise, setNumber, status, values = {}) {
  const row = {
    session_id: session.id,
    user_id: session.user_id,
    exercise_position: exercise.position,
    exercise_name: exercise.exercise_name,
    kind: exercise.kind,
    set_number: setNumber,
    status,
    reps: null,
    weight: null,
    weight_unit: null,
    duration_seconds: null,
    updated_at: new Date().toISOString()
  }
  if (status === 'skipped') return row
  if (status !== 'done') throw new SessionError('INVALID_STATUS', `Statut de série inconnu : ${status}`)

  if (exercise.kind === 'cardio') {
    const duration = toPositiveIntOrNull(values.duration_seconds)
    if (duration === null) throw new SessionError('INVALID_SET', 'Indique une durée supérieure à zéro.')
    return { ...row, duration_seconds: duration }
  }

  const reps = toPositiveIntOrNull(values.reps)
  if (reps === null) throw new SessionError('INVALID_SET', 'Indique un nombre de répétitions entier supérieur à zéro.')
  const weight = toNumberOrNull(values.weight)
  if (weight !== null && weight < 0) throw new SessionError('INVALID_SET', 'La charge ne peut pas être négative.')
  // Charge vide ou nulle = poids du corps : aucune charge enregistrée
  return weight
    ? { ...row, reps, weight, weight_unit: values.weight_unit === 'lbs' ? 'lbs' : 'kg' }
    : { ...row, reps }
}

// Upsert sur (séance, exercice, n° de série) : une nouvelle tentative ne crée pas de doublon
async function upsertSetRows(rows) {
  if (rows.length === 0) return []
  const { data, error } = await supabase
    .from('workout_session_sets')
    .upsert(rows, { onConflict: SET_CONFLICT_KEY })
    .select()
  if (error) throw error
  return data
}

export async function saveSet(session, exercise, setNumber, status, values) {
  const [saved] = await upsertSetRows([buildSetRow(session, exercise, setNumber, status, values)])
  return saved
}

// Passer un exercice : ignore ses séries non saisies, garde celles déjà effectuées
export async function skipExercise(session, exercise, setNumbers) {
  const recorded = new Set(
    (session.workout_session_sets ?? [])
      .filter((s) => s.exercise_position === exercise.position && s.status === 'done')
      .map((s) => s.set_number)
  )
  const rows = setNumbers
    .filter((n) => !recorded.has(n))
    .map((n) => buildSetRow(session, exercise, n, 'skipped'))
  return upsertSetRows(rows)
}

// Ne passe la séance à "terminée" que si l'écriture réussit ; idempotent en cas de nouvelle tentative
export async function completeSession(session) {
  const { data: doneSets, error: doneError } = await supabase
    .from('workout_session_sets')
    .select('id')
    .eq('session_id', session.id)
    .eq('status', 'done')
    .limit(1)
  if (doneError) throw doneError
  if (!doneSets || doneSets.length === 0) {
    throw new SessionError('EMPTY_SESSION', 'Valide au moins une série avant de terminer la séance.')
  }

  // completed_at et duration_seconds sont fixés par le trigger SQL (horloge serveur)
  const { data, error } = await supabase
    .from('workout_sessions')
    .update({ status: 'completed' })
    .eq('id', session.id)
    .eq('status', 'in_progress')
    .select(SESSION_SELECT)
  if (error) throw error

  let completed = data?.[0]
  if (!completed) {
    // Déjà terminée : double pression ou réponse perdue lors d'un premier essai
    const { data: current, error: readError } = await supabase
      .from('workout_sessions')
      .select(SESSION_SELECT)
      .eq('id', session.id)
      .maybeSingle()
    if (readError) throw readError
    if (current?.status !== 'completed') {
      throw new SessionError('NOT_COMPLETED', "La séance n'a pas pu être terminée.")
    }
    completed = current
  }

  try {
    await logActivity(session.user_id, true, false) // has_workout = true
  } catch (error) {
    console.error('Error logging activity for streak:', error)
    // Ne pas bloquer : la séance est bien enregistrée
  }
  return completed
}

// Abandonner : supprime la séance en cours et ses séries (jamais une séance terminée)
export async function abandonSession(sessionId) {
  const { error } = await supabase
    .from('workout_sessions')
    .delete()
    .eq('id', sessionId)
    .eq('status', 'in_progress')
  if (error) throw error
}

// ========== Modification d'une séance terminée ==========

const editNotAllowed = (migration) =>
  new SessionError(
    'EDIT_NOT_ALLOWED',
    `La modification des séances terminées n'est pas encore activée dans Supabase : la migration « ${migration} » doit être appliquée.`
  )

// Corrige, ajoute et supprime des séries d'une séance terminée ; la séance elle-même reste inchangée.
// edits = [{ set, values }], additions = [{ exercise: { position, exercise_name, kind }, setNumber, values }], removedIds = [id].
// Tout est validé avant la première écriture. Écritures sans transaction, dans l'ordre : ajouts, suppressions, corrections.
// shortcut: un échec en cours de route laisse une partie des changements appliquée (l'historique est rechargé). RPC SQL si besoin.
export async function saveCompletedSessionChanges(session, { edits = [], additions = [], removedIds = [] }) {
  const patches = edits.map(({ set, values }) => {
    const exercise = { position: set.exercise_position, exercise_name: set.exercise_name, kind: set.kind }
    const row = buildSetRow(session, exercise, set.set_number, 'done', values)
    return {
      id: set.id,
      patch: {
        reps: row.reps,
        weight: row.weight,
        weight_unit: row.weight_unit,
        duration_seconds: row.duration_seconds,
        updated_at: row.updated_at
      }
    }
  })
  const newRows = additions.map(({ exercise, setNumber, values }) => buildSetRow(session, exercise, setNumber, 'done', values))

  const doneKept = (session.workout_session_sets ?? []).filter((s) => s.status === 'done' && !removedIds.includes(s.id)).length
  if (doneKept + newRows.length === 0) {
    throw new SessionError('EMPTY_SESSION', 'Une séance terminée doit garder au moins une série effectuée.')
  }

  if (newRows.length > 0) {
    const { error } = await supabase.from('workout_session_sets').insert(newRows)
    // Sans la politique d'insertion, Supabase refuse la ligne (42501)
    if (error) throw error.code === '42501' ? editNotAllowed('workout_session_sets_edit_structure') : error
  }

  if (removedIds.length > 0) {
    const { data, error } = await supabase
      .from('workout_session_sets')
      .delete()
      .in('id', removedIds)
      .eq('session_id', session.id)
      .select('id')
    if (error) throw error
    // RLS : sans la migration, les lignes sont filtrées sans erreur
    if ((data?.length ?? 0) !== removedIds.length) throw editNotAllowed('workout_session_sets_edit_structure')
  }

  const updated = []
  for (const { id, patch } of patches) {
    const { data, error } = await supabase
      .from('workout_session_sets')
      .update(patch)
      .eq('id', id)
      .eq('session_id', session.id)
      .select()
    if (error) throw error
    // RLS : sans la migration, la ligne est filtrée sans erreur
    if (!data || data.length === 0) throw editNotAllowed('workout_session_sets_edit_completed')
    updated.push(data[0])
  }
  return updated
}

// Corrige seulement les valeurs des séries effectuées
export const updateCompletedSessionSets = (session, edits) => saveCompletedSessionChanges(session, { edits })

// Supprime définitivement une séance terminée et ses séries (cascade)
export async function deleteCompletedSession(sessionId) {
  const { data, error } = await supabase
    .from('workout_sessions')
    .delete()
    .eq('id', sessionId)
    .eq('status', 'completed')
    .select('id')
  if (error) throw error
  if (!data || data.length === 0) {
    throw new SessionError('NOT_FOUND', 'Séance introuvable : elle a peut-être déjà été supprimée.')
  }
}

// ========== Historique ==========

// shortcut: 100 dernières séances terminées, filtrées côté client ; paginer si l'historique devient long
export async function getCompletedSessions(userId, limit = 100) {
  const { data, error } = await supabase
    .from('workout_sessions')
    .select(SESSION_SELECT)
    .eq('user_id', userId)
    .eq('status', 'completed')
    .order('completed_at', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data || []
}

const bySetOrder = (a, b) => a.exercise_position - b.exercise_position || a.set_number - b.set_number

// Séries effectuées d'un exercice, regroupées par séance terminée, de la plus récente à la plus ancienne
export function getExercisePerformances(sessions, exerciseName) {
  return sessions
    .filter((s) => s.status === 'completed' && s.completed_at)
    .map((s) => ({
      sessionId: s.id,
      completedAt: s.completed_at,
      durationSeconds: s.duration_seconds,
      sets: (s.workout_session_sets ?? [])
        .filter((set) => set.status === 'done' && set.exercise_name === exerciseName)
        .sort(bySetOrder)
    }))
    .filter((p) => p.sets.length > 0)
    .sort((a, b) => new Date(b.completedAt) - new Date(a.completedAt))
}

// Séries de force chargées, dans l'unité de la séance la plus récente : jamais de mélange kg / lbs
export function getStrengthSeries(performances) {
  const weighted = performances
    .map((p) => ({ ...p, sets: p.sets.filter((s) => s.kind === 'strength' && Number(s.weight) > 0 && s.weight_unit) }))
    .filter((p) => p.sets.length > 0)
  if (weighted.length === 0) return { unit: null, sessions: [], excludedSessions: 0 }

  const unit = weighted[0].sets[0].weight_unit
  const sessions = weighted
    .map((p) => {
      const sets = p.sets.filter((s) => s.weight_unit === unit)
      return sets.length > 0
        ? { ...p, sets, topWeight: Math.max(...sets.map((s) => Number(s.weight))) }
        : null
    })
    .filter(Boolean)
  return { unit, sessions, excludedSessions: weighted.length - sessions.length }
}

// Séries effectuées d'une séance, regroupées par exercice dans l'ordre du programme
export function groupSessionSets(session) {
  const groups = new Map()
  for (const set of [...(session.workout_session_sets ?? [])].sort(bySetOrder)) {
    if (set.status !== 'done') continue
    if (!groups.has(set.exercise_position)) {
      groups.set(set.exercise_position, { exercise_name: set.exercise_name, kind: set.kind, sets: [] })
    }
    groups.get(set.exercise_position).sets.push(set)
  }
  return [...groups.values()]
}
