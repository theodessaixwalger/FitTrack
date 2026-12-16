import { useState, useEffect } from 'react'
import { X, Check, SkipForward, Plus, FlagCheckered, Trash } from '@phosphor-icons/react'
import { saveSet, skipExercise, completeSession, abandonSession, classifySessionError, getSessionErrorMessage } from '../services/workoutSessionService'
import { loadSessionDrafts, saveSessionDrafts, clearSessionDrafts } from '../utils/sessionDrafts'

const pad = (n) => String(n).padStart(2, '0')
const formatTime = (iso) => {
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

const EDIT_NOT_ENABLED =
  "La modification des séances terminées n'est pas encore activée dans Supabase : les migrations « workout_session_sets_edit_completed » et « workout_session_sets_edit_structure » doivent être appliquées."

// Message d'erreur affiché dans la séance : la saisie en cours reste sur l'appareil
const errorMessage = (err, isEdit) => {
  const kind = classifySessionError(err)
  // Séance terminée : sans les migrations, la RLS refuse l'écriture
  if (isEdit && kind === 'permission') return EDIT_NOT_ENABLED
  return ['network', 'unknown'].includes(kind)
    ? `${getSessionErrorMessage(err)} Ta séance et ta saisie sont conservées.`
    : getSessionErrorMessage(err)
}

// Valeurs affichées dans les champs : série déjà saisie, sinon valeurs prévues (préremplissage seulement)
function initialValues(exercise, planned, record) {
  const source = record?.status === 'done' ? record : planned
  if (exercise.kind === 'cardio') {
    const total = source?.duration_seconds ?? 0
    return { min: total ? Math.floor(total / 60) : '', sec: total ? total % 60 : '' }
  }
  return {
    reps: source?.reps ?? '',
    weight: source?.weight ?? '',
    weight_unit: source?.weight_unit ?? planned?.weight_unit ?? 'kg'
  }
}

function WorkoutSessionModal({ session, onSessionChange, onClose, onCompleted, onAbandoned }) {
  // Valeurs provisoires (non validées) restaurées après un rechargement ; jamais envoyées à Supabase
  const [drafts, setDrafts] = useState(() => loadSessionDrafts(session.id).drafts)
  const [displayCount, setDisplayCount] = useState(() => loadSessionDrafts(session.id).displayCount)

  useEffect(() => {
    saveSessionDrafts(session.id, { drafts, displayCount })
  }, [session.id, drafts, displayCount])
  const [busyKey, setBusyKey] = useState(null)
  const [error, setError] = useState(null)

  const [addedExercises, setAddedExercises] = useState([])
  const [newExercise, setNewExercise] = useState({ name: '', kind: 'strength' })

  // Séance terminée rouverte pour la modifier : pas de fin ni d'abandon, chaque ✓ enregistre directement
  const isEdit = session.status === 'completed'
  const recorded = session.workout_session_sets ?? []
  // Exercices du programme, puis ceux ajoutés hors programme (déjà enregistrés, ou ajoutés ici sans série validée)
  const planExercises = session.plan?.exercises ?? []
  const outOfPlan = []
  for (const s of recorded) {
    if (![...planExercises, ...outOfPlan].some((e) => e.position === s.exercise_position)) {
      outOfPlan.push({ position: s.exercise_position, exercise_name: s.exercise_name, kind: s.kind, sets: [] })
    }
  }
  // shortcut: un exercice ajouté sans série validée n'est pas conservé à la fermeture ; le stocker avec les brouillons si besoin
  const exercises = [
    ...planExercises,
    ...outOfPlan,
    ...addedExercises.filter((a) => !outOfPlan.some((e) => e.position === a.position))
  ].sort((a, b) => a.position - b.position)
  const recordFor = (position, setNumber) =>
    recorded.find((s) => s.exercise_position === position && s.set_number === setNumber)

  const setNumbersFor = (exercise) => {
    const maxRecorded = Math.max(0, ...recorded.filter((s) => s.exercise_position === exercise.position).map((s) => s.set_number))
    const count = Math.max(exercise.sets.length, 1, maxRecorded, displayCount[exercise.position] ?? 0)
    return Array.from({ length: count }, (_, i) => i + 1)
  }

  const valuesFor = (exercise, setNumber) =>
    drafts[`${exercise.position}:${setNumber}`] ??
    initialValues(exercise, exercise.sets.find((s) => s.set_number === setNumber), recordFor(exercise.position, setNumber))

  const updateDraft = (exercise, setNumber, field, value) => {
    const key = `${exercise.position}:${setNumber}`
    setDrafts((prev) => ({ ...prev, [key]: { ...valuesFor(exercise, setNumber), [field]: value } }))
  }

  const mergeRows = (rows) => {
    const next = recorded.filter((s) => !rows.some((r) => r.exercise_position === s.exercise_position && r.set_number === s.set_number))
    onSessionChange({ ...session, workout_session_sets: [...next, ...rows] })
  }

  const run = async (key, action) => {
    if (busyKey) return
    setBusyKey(key)
    setError(null)
    try {
      await action()
    } catch (err) {
      console.error('Erreur séance:', err)
      setError(errorMessage(err, isEdit))
    } finally {
      setBusyKey(null)
    }
  }

  const handleSaveSet = (exercise, setNumber, status) => {
    if (isEdit && status === 'skipped' && doneCount === 1 && recordFor(exercise.position, setNumber)?.status === 'done') {
      setError('Une séance terminée doit garder au moins une série effectuée. Pour tout effacer, supprime la séance depuis l’historique.')
      return
    }
    return run(`${exercise.position}:${setNumber}`, async () => {
      const v = valuesFor(exercise, setNumber)
      const values = exercise.kind === 'cardio'
        ? { duration_seconds: (Number(v.min) || 0) * 60 + (Number(v.sec) || 0) }
        : v
      const saved = await saveSet(session, exercise, setNumber, status, values)
      mergeRows([saved])
      setDrafts((prev) => {
        const next = { ...prev }
        delete next[`${exercise.position}:${setNumber}`]
        return next
      })
    })
  }

  const handleSkipExercise = (exercise) =>
    run(`skip:${exercise.position}`, async () => {
      const pending = setNumbersFor(exercise).filter((n) => !recordFor(exercise.position, n))
      mergeRows(await skipExercise(session, exercise, pending))
      setDrafts((prev) => {
        const next = { ...prev }
        for (const n of pending) delete next[`${exercise.position}:${n}`]
        return next
      })
    })

  const handleComplete = () =>
    run('complete', async () => {
      const completed = await completeSession(session)
      clearSessionDrafts(session.id)
      onCompleted(completed)
    })

  const handleAbandon = () => {
    if (!confirm('Abandonner la séance ? Les séries saisies seront supprimées et rien ne sera ajouté à l’historique.')) return
    run('abandon', async () => {
      await abandonSession(session.id)
      clearSessionDrafts(session.id)
      onAbandoned()
    })
  }

  const handleAddExercise = () => {
    const name = newExercise.name.trim()
    if (!name) {
      setError('Donne un nom à l’exercice à ajouter.')
      return
    }
    const position = Math.max(-1, ...exercises.map((e) => e.position), ...recorded.map((s) => s.exercise_position)) + 1
    setAddedExercises((prev) => [...prev, { position, exercise_name: name, kind: newExercise.kind, sets: [] }])
    setNewExercise((prev) => ({ ...prev, name: '' }))
    setError(null)
  }

  // Séance terminée : les valeurs non validées (✓) sont abandonnées à la fermeture
  const handleClose = () => {
    if (isEdit) {
      if (Object.keys(drafts).length > 0 && !confirm('Certaines séries ne sont pas validées (✓) et seront perdues. Fermer quand même ?')) return
      clearSessionDrafts(session.id)
    }
    onClose()
  }

  const doneCount = recorded.filter((s) => s.status === 'done').length
  const remaining = exercises.filter((ex) => setNumbersFor(ex).some((n) => !recordFor(ex.position, n))).length

  return (
    <div className="modal-overlay" style={{ padding: '12px' }}>
      <div className="modal-content modal-large" style={{ maxHeight: '94vh' }}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h2 style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {isEdit ? 'Modifier · ' : ''}{session.plan?.day_name || 'Séance'}
            </h2>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600, marginTop: '4px' }}>
              {isEdit
                ? `Séance du ${new Date(session.completed_at).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} · chaque ✓ enregistre la série`
                : <>Commencée à {formatTime(session.started_at)} · {remaining === 0 ? 'tous les exercices sont saisis' : `${remaining} exercice${remaining > 1 ? 's' : ''} restant${remaining > 1 ? 's' : ''}`}</>}
            </div>
          </div>
          <button className="modal-close" onClick={handleClose} aria-label={isEdit ? 'Fermer' : 'Réduire la séance (elle reste en cours)'}>
            <X weight="bold" size={22} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: '16px' }}>
          {exercises.map((exercise) => {
            const numbers = setNumbersFor(exercise)
            const done = numbers.filter((n) => recordFor(exercise.position, n)?.status === 'done').length
            const isFinished = numbers.every((n) => recordFor(exercise.position, n))
            const isCardio = exercise.kind === 'cardio'

            return (
              <div key={exercise.position} className="card" style={{ marginBottom: '14px', padding: '14px', opacity: isFinished ? 0.75 : 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 700 }}>{exercise.exercise_name}</div>
                    <div style={{ fontSize: '12px', fontWeight: 600, color: isCardio ? '#FF6B35' : 'var(--text-secondary)', marginTop: '2px' }}>
                      {done}/{numbers.length} {isCardio ? 'intervalle(s)' : 'série(s)'} effectuée(s)
                    </div>
                  </div>
                  {!isFinished && !isEdit && (
                    <button
                      type="button"
                      className="row-action"
                      disabled={!!busyKey}
                      onClick={() => handleSkipExercise(exercise)}
                    >
                      <SkipForward size={14} /> Passer
                    </button>
                  )}
                </div>

                {numbers.map((n) => {
                  const record = recordFor(exercise.position, n)
                  const v = valuesFor(exercise, n)
                  const key = `${exercise.position}:${n}`
                  const status = record?.status ?? 'pending'
                  const busy = busyKey === key
                  const isDraft = key in drafts && status !== 'skipped'

                  return (
                    <div
                      key={n}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '8px',
                        marginBottom: '6px',
                        borderRadius: 'var(--r-xs)',
                        border: isDraft
                          ? '1px dashed var(--warning)'
                          : status === 'done' ? '1px solid var(--accent-line)' : '1px solid var(--border)',
                        background: status === 'done' ? 'var(--accent-ghost)' : 'transparent',
                        opacity: status === 'skipped' ? 0.5 : 1
                      }}
                    >
                      <span
                        title={isDraft ? 'Saisie non validée' : undefined}
                        aria-label={isDraft ? `Série ${n}, saisie non validée` : `Série ${n}`}
                        style={{ width: '22px', fontSize: '12px', fontWeight: 700, color: isDraft ? 'var(--warning)' : 'var(--text-secondary)', flexShrink: 0 }}
                      >
                        {n}
                      </span>

                      {isCardio ? (
                        <>
                          <input className="input" type="number" inputMode="numeric" min="0" aria-label={`Minutes, intervalle ${n}`}
                            value={v.min} onChange={(e) => updateDraft(exercise, n, 'min', e.target.value)}
                            style={{ width: '60px', padding: '8px', textAlign: 'center' }} />
                          <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>min</span>
                          <input className="input" type="number" inputMode="numeric" min="0" max="59" aria-label={`Secondes, intervalle ${n}`}
                            value={v.sec} onChange={(e) => updateDraft(exercise, n, 'sec', e.target.value)}
                            style={{ width: '60px', padding: '8px', textAlign: 'center' }} />
                          <span style={{ fontSize: '12px', color: 'var(--text-secondary)', flex: 1 }}>s</span>
                        </>
                      ) : (
                        <>
                          <input className="input" type="number" inputMode="numeric" min="1" aria-label={`Répétitions, série ${n}`}
                            value={v.reps} onChange={(e) => updateDraft(exercise, n, 'reps', e.target.value)}
                            style={{ width: '56px', padding: '8px', textAlign: 'center' }} />
                          <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>×</span>
                          <input className="input" type="number" inputMode="decimal" min="0" step="0.25" aria-label={`Charge, série ${n}`}
                            value={v.weight} placeholder="PDC" onChange={(e) => updateDraft(exercise, n, 'weight', e.target.value)}
                            style={{ width: '68px', padding: '8px', textAlign: 'center' }} />
                          <select className="input" aria-label={`Unité, série ${n}`}
                            value={v.weight_unit} onChange={(e) => updateDraft(exercise, n, 'weight_unit', e.target.value)}
                            style={{ width: '62px', padding: '8px 4px', flex: 1 }}>
                            <option value="kg">kg</option>
                            <option value="lbs">lbs</option>
                          </select>
                        </>
                      )}

                      <button
                        type="button"
                        className="icon-btn icon-btn-ghost is-accent"
                        disabled={!!busyKey}
                        onClick={() => handleSaveSet(exercise, n, 'done')}
                        aria-label={status === 'done' ? `Mettre à jour la série ${n}` : `Valider la série ${n}`}
                        title={status === 'done' ? 'Mettre à jour' : 'Valider la série'}
                      >
                        {busy ? <div className="spinner" style={{ width: 16, height: 16 }} /> : <Check weight="bold" size={18} />}
                      </button>
                      {status !== 'skipped' && (
                        <button
                          type="button"
                          className="icon-btn icon-btn-ghost is-danger"
                          disabled={!!busyKey}
                          onClick={() => handleSaveSet(exercise, n, 'skipped')}
                          aria-label={`Ignorer la série ${n}`}
                          title="Ignorer la série"
                        >
                          <SkipForward size={16} />
                        </button>
                      )}
                    </div>
                  )
                })}

                <button
                  type="button"
                  className="row-action"
                  disabled={!!busyKey}
                  onClick={() => setDisplayCount((prev) => ({ ...prev, [exercise.position]: numbers.length + 1 }))}
                  style={{ marginTop: '4px' }}
                >
                  <Plus size={14} /> {isCardio ? 'Intervalle' : 'Série'}
                </button>
              </div>
            )
          })}

          <div className="card" style={{ padding: '14px', display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="input" aria-label="Nom de l’exercice à ajouter" placeholder="Ajouter un exercice"
              value={newExercise.name} onChange={(e) => setNewExercise((prev) => ({ ...prev, name: e.target.value }))}
              style={{ flex: 1, minWidth: '140px', padding: '8px' }} />
            <select className="input" aria-label="Type de l’exercice à ajouter"
              value={newExercise.kind} onChange={(e) => setNewExercise((prev) => ({ ...prev, kind: e.target.value }))}
              style={{ width: 'auto', padding: '8px 4px' }}>
              <option value="strength">Musculation</option>
              <option value="cardio">Cardio</option>
            </select>
            <button type="button" className="row-action" disabled={!!busyKey} onClick={handleAddExercise}>
              <Plus size={14} /> Exercice
            </button>
          </div>
        </div>

        <div className="modal-footer" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
          {Object.keys(drafts).length > 0 && (
            <div style={{ fontSize: '12px', color: 'var(--warning)', fontWeight: 600 }}>
              Les séries en pointillé ne sont pas validées : elles ne comptent pas tant que tu n’as pas appuyé sur ✓.
            </div>
          )}
          {error && (
            <div role="alert" style={{ color: 'var(--danger)', fontSize: '13px', fontWeight: 600 }}>
              {error}
            </div>
          )}
          {isEdit ? (
            <button type="button" className="btn" disabled={!!busyKey} onClick={handleClose} style={{ width: '100%' }}>
              Fermer
            </button>
          ) : (
            <>
            <button
              type="button"
              className="btn"
              disabled={!!busyKey || doneCount === 0}
              onClick={handleComplete}
              style={{ width: '100%' }}
            >
              <FlagCheckered size={18} weight="bold" />
              {busyKey === 'complete' ? 'Enregistrement…' : 'Terminer la séance'}
            </button>
            {doneCount === 0 && (
              <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', textAlign: 'center' }}>
                Valide au moins une série pour pouvoir terminer.
              </div>
            )}
            <button
              type="button"
              className="row-action is-danger"
              disabled={!!busyKey}
              onClick={handleAbandon}
              style={{ alignSelf: 'center' }}
            >
              <Trash size={14} /> Abandonner la séance
            </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default WorkoutSessionModal
