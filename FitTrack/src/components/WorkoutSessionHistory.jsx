import { useState, useEffect } from 'react'
import { CaretRight, Clock, PencilSimple, Plus, Trash, X } from '@phosphor-icons/react'
import {
  deleteCompletedSession,
  getCompletedSessions,
  getSessionErrorMessage,
  groupSessionSets,
  saveCompletedSessionChanges
} from '../services/workoutSessionService'
import { formatSet } from '../utils/workoutFormat'

const pad = (n) => String(n).padStart(2, '0')

const formatSessionDuration = (secs) => {
  if (secs == null) return null
  const h = Math.floor(secs / 3600)
  const m = Math.round((secs % 3600) / 60)
  return h > 0 ? `${h} h ${pad(m)}` : `${m} min`
}

// Valeurs des champs d'une série, au même format que la saisie en séance
const toFormValues = (set) =>
  set.kind === 'cardio'
    ? { min: Math.floor(set.duration_seconds / 60), sec: set.duration_seconds % 60 }
    : { reps: set.reps ?? '', weight: set.weight ?? '', weight_unit: set.weight_unit ?? 'kg' }

const emptyFormValues = (kind) => (kind === 'cardio' ? { min: '', sec: '' } : { reps: '', weight: '', weight_unit: 'kg' })

const toSetValues = (set, v) =>
  set.kind === 'cardio' ? { duration_seconds: (Number(v.min) || 0) * 60 + (Number(v.sec) || 0) } : v

// Plus grand numéro déjà utilisé à cette position, y compris par les séries ignorées (contrainte d'unicité)
const maxSetNumber = (session, position, added) =>
  Math.max(
    0,
    ...(session.workout_session_sets ?? []).filter((s) => s.exercise_position === position).map((s) => s.set_number),
    ...added.filter((a) => a.exercise_position === position).map((a) => a.set_number)
  )

// Lignes affichées en édition : séries effectuées non supprimées + séries ajoutées, par exercice
function buildEditGroups(session, editing) {
  const byPosition = new Map()
  const push = (item) => {
    if (!byPosition.has(item.exercise_position)) {
      byPosition.set(item.exercise_position, { exercise_position: item.exercise_position, exercise_name: item.exercise_name, kind: item.kind, sets: [] })
    }
    byPosition.get(item.exercise_position).sets.push(item)
  }
  for (const set of session.workout_session_sets ?? []) {
    if (set.status === 'done' && !editing.removedIds.includes(set.id)) push({ ...set, key: set.id })
  }
  for (const added of editing.added) push(added)
  return [...byPosition.values()]
    .sort((a, b) => a.exercise_position - b.exercise_position)
    .map((group) => ({ ...group, sets: group.sets.sort((a, b) => a.set_number - b.set_number) }))
}

const inputStyle = { padding: '8px', textAlign: 'center' }

// Séances terminées uniquement : les séances en cours ou abandonnées n'apparaissent jamais ici
function WorkoutSessionHistory({ userId, refreshKey }) {
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [expanded, setExpanded] = useState(null)
  const [limit, setLimit] = useState(5)
  const [reloadKey, setReloadKey] = useState(0)
  // { sessionId, values: { [key]: champs }, removedIds, added: [séries ajoutées], seq, newName, newKind }
  const [editing, setEditing] = useState(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setLoading(true)
    getCompletedSessions(userId)
      .then((data) => { if (!cancelled) { setSessions(data); setLoadError(null) } })
      .catch((error) => {
        console.error('Erreur chargement séances:', error)
        if (!cancelled) setLoadError(error)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId, refreshKey, reloadKey])

  const startEditing = (session) => {
    const values = {}
    for (const group of groupSessionSets(session)) for (const set of group.sets) values[set.id] = toFormValues(set)
    setActionError(null)
    setEditing({ sessionId: session.id, values, removedIds: [], added: [], seq: 0, newName: '', newKind: 'strength' })
  }

  const updateField = (key, field, value) =>
    setEditing((prev) => ({ ...prev, values: { ...prev.values, [key]: { ...prev.values[key], [field]: value } } }))

  const addSet = (session, group) =>
    setEditing((prev) => {
      const key = `new-${prev.seq + 1}`
      const added = {
        key,
        exercise_position: group.exercise_position,
        exercise_name: group.exercise_name,
        kind: group.kind,
        set_number: maxSetNumber(session, group.exercise_position, prev.added) + 1
      }
      return { ...prev, seq: prev.seq + 1, added: [...prev.added, added], values: { ...prev.values, [key]: emptyFormValues(group.kind) } }
    })

  const addExercise = (session) => {
    const name = editing.newName.trim()
    if (!name) {
      setActionError('Donne un nom à l’exercice oublié.')
      return
    }
    setActionError(null)
    setEditing((prev) => {
      const key = `new-${prev.seq + 1}`
      const position = Math.max(
        -1,
        ...(session.workout_session_sets ?? []).map((s) => s.exercise_position),
        ...prev.added.map((a) => a.exercise_position)
      ) + 1
      const added = { key, exercise_position: position, exercise_name: name, kind: prev.newKind, set_number: 1 }
      return {
        ...prev,
        seq: prev.seq + 1,
        newName: '',
        added: [...prev.added, added],
        values: { ...prev.values, [key]: emptyFormValues(prev.newKind) }
      }
    })
  }

  // Une série existante est marquée pour suppression ; une série ajoutée est simplement retirée
  const removeSet = (set) =>
    setEditing((prev) => (set.id
      ? { ...prev, removedIds: [...prev.removedIds, set.id] }
      : { ...prev, added: prev.added.filter((a) => a.key !== set.key) }))

  const run = async (action) => {
    setBusy(true)
    setActionError(null)
    try {
      await action()
    } catch (error) {
      console.error('Erreur séance terminée:', error)
      setActionError(getSessionErrorMessage(error))
      setReloadKey((k) => k + 1) // affiche l'état réel après un échec éventuellement partiel
    } finally {
      setBusy(false)
    }
  }

  const handleSave = (session) => {
    const items = buildEditGroups(session, editing).flatMap((group) => group.sets)
    run(async () => {
      const edits = items
        .filter((set) => set.id)
        .map((set) => ({ set, values: toSetValues(set, editing.values[set.key]) }))
      const additions = items
        .filter((set) => !set.id)
        .map((set) => ({
          exercise: { position: set.exercise_position, exercise_name: set.exercise_name, kind: set.kind },
          setNumber: set.set_number,
          values: toSetValues(set, editing.values[set.key])
        }))
      await saveCompletedSessionChanges(session, { edits, additions, removedIds: editing.removedIds })
      setEditing(null)
      setReloadKey((k) => k + 1)
    })
  }

  const handleDelete = (session) => {
    if (!confirm('Supprimer définitivement cette séance et toutes ses séries ?')) return
    run(async () => {
      await deleteCompletedSession(session.id)
      setEditing(null)
      setExpanded(null)
      setReloadKey((k) => k + 1)
    })
  }

  if (loading && sessions.length === 0) return null

  return (
    <div className="section">
      <div className="section-header">
        <h2 className="section-title">Séances terminées</h2>
      </div>

      {loadError ? (
        <div role="alert" style={{ fontSize: '13px', color: 'var(--text-secondary)', fontWeight: 600 }}>
          Impossible de charger l’historique des séances. {getSessionErrorMessage(loadError)}
        </div>
      ) : sessions.length === 0 ? (
        <div style={{
          padding: '24px', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '14px', fontWeight: 600,
          background: 'var(--surface)', borderRadius: '16px', border: '2px dashed var(--border-light)'
        }}>
          Aucune séance terminée. Démarre une séance depuis un jour de ton programme.
        </div>
      ) : (
        <div className="card">
          <div className="card-body" style={{ padding: 0 }}>
            {sessions.slice(0, limit).map((session, index) => {
              const isOpen = expanded === session.id
              const isEditing = editing?.sessionId === session.id
              const groups = groupSessionSets(session)
              const duration = formatSessionDuration(session.duration_seconds)
              return (
                <div key={session.id} style={{ borderBottom: index < Math.min(limit, sessions.length) - 1 ? '1px solid var(--border-light)' : 'none' }}>
                  <button
                    type="button"
                    onClick={() => { setExpanded(isOpen ? null : session.id); setEditing(null); setActionError(null) }}
                    aria-expanded={isOpen}
                    style={{
                      display: 'flex', alignItems: 'center', gap: '12px', width: '100%', padding: '12px 16px',
                      background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit'
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: '15px', fontWeight: 700 }}>
                        {new Date(session.completed_at).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' })}
                        {session.plan?.day_name ? ` · ${session.plan.day_name}` : ''}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600, marginTop: '2px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <span>{groups.length} exercice{groups.length > 1 ? 's' : ''}</span>
                        {duration && <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}><Clock size={12} /> {duration}</span>}
                      </div>
                    </div>
                    <CaretRight weight="bold" size={16} color="var(--text-secondary)"
                      style={{ transition: 'transform 0.2s ease', transform: isOpen ? 'rotate(90deg)' : 'none' }} />
                  </button>

                  {isOpen && (
                    <div style={{ padding: '0 16px 14px' }}>
                      {(isEditing ? buildEditGroups(session, editing) : groups).map((group, i) => (
                        <div key={i} style={{ marginBottom: '8px' }}>
                          <div style={{ fontSize: '13px', fontWeight: 700 }}>{group.exercise_name}</div>
                          {isEditing ? (
                            <>
                              {group.sets.map((set) => {
                                const v = editing.values[set.key]
                                return (
                                  <div key={set.key} style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                                    <span style={{ width: '22px', fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>{set.set_number}</span>
                                    {set.kind === 'cardio' ? (
                                      <>
                                        <input className="input" type="number" inputMode="numeric" min="0" aria-label={`Minutes, série ${set.set_number}`}
                                          value={v.min} onChange={(e) => updateField(set.key, 'min', e.target.value)} style={{ ...inputStyle, width: '60px' }} />
                                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>min</span>
                                        <input className="input" type="number" inputMode="numeric" min="0" max="59" aria-label={`Secondes, série ${set.set_number}`}
                                          value={v.sec} onChange={(e) => updateField(set.key, 'sec', e.target.value)} style={{ ...inputStyle, width: '60px' }} />
                                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>s</span>
                                      </>
                                    ) : (
                                      <>
                                        <input className="input" type="number" inputMode="numeric" min="1" aria-label={`Répétitions, série ${set.set_number}`}
                                          value={v.reps} onChange={(e) => updateField(set.key, 'reps', e.target.value)} style={{ ...inputStyle, width: '56px' }} />
                                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>×</span>
                                        <input className="input" type="number" inputMode="decimal" min="0" step="0.25" aria-label={`Charge, série ${set.set_number}`}
                                          value={v.weight} placeholder="PDC" onChange={(e) => updateField(set.key, 'weight', e.target.value)} style={{ ...inputStyle, width: '68px' }} />
                                        <select className="input" aria-label={`Unité, série ${set.set_number}`}
                                          value={v.weight_unit} onChange={(e) => updateField(set.key, 'weight_unit', e.target.value)} style={{ width: '62px', padding: '8px 4px' }}>
                                          <option value="kg">kg</option>
                                          <option value="lbs">lbs</option>
                                        </select>
                                      </>
                                    )}
                                    <button type="button" className="row-action" disabled={busy} onClick={() => removeSet(set)}
                                      aria-label={`Supprimer la série ${set.set_number}`} style={{ color: 'var(--danger)', padding: '4px' }}>
                                      <X size={14} />
                                    </button>
                                  </div>
                                )
                              })}
                              <button type="button" className="row-action" disabled={busy} onClick={() => addSet(session, group)} style={{ marginTop: '6px' }}>
                                <Plus size={12} /> Série
                              </button>
                            </>
                          ) : (
                            <div style={{ fontSize: '13px', color: group.kind === 'cardio' ? '#FF6B35' : 'var(--text-secondary)', fontWeight: 600 }}>
                              {group.sets.map(formatSet).join(' · ')}
                            </div>
                          )}
                        </div>
                      ))}

                      {isEditing && (
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '12px' }}>
                          <input className="input" aria-label="Nom de l’exercice oublié" placeholder="Exercice oublié" value={editing.newName}
                            onChange={(e) => setEditing((prev) => ({ ...prev, newName: e.target.value }))}
                            style={{ flex: 1, minWidth: '140px', padding: '8px' }} />
                          <select className="input" aria-label="Type de l’exercice oublié" value={editing.newKind}
                            onChange={(e) => setEditing((prev) => ({ ...prev, newKind: e.target.value }))}
                            style={{ width: 'auto', padding: '8px 4px' }}>
                            <option value="strength">Musculation</option>
                            <option value="cardio">Cardio</option>
                          </select>
                          <button type="button" className="row-action" disabled={busy} onClick={() => addExercise(session)}>
                            <Plus size={12} /> Exercice
                          </button>
                        </div>
                      )}

                      {actionError && (
                        <div role="alert" style={{ fontSize: '13px', color: 'var(--danger)', fontWeight: 600, margin: '8px 0' }}>
                          {actionError}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        {isEditing ? (
                          <>
                            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => handleSave(session)}>
                              {busy ? 'Enregistrement...' : 'Enregistrer'}
                            </button>
                            <button type="button" className="btn btn-outline" disabled={busy} onClick={() => { setEditing(null); setActionError(null) }}>
                              Annuler
                            </button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="row-action" disabled={busy} onClick={() => startEditing(session)}>
                              <PencilSimple size={14} /> Modifier
                            </button>
                            <button type="button" className="row-action" disabled={busy} onClick={() => handleDelete(session)}
                              style={{ color: 'var(--danger)' }}>
                              <Trash size={14} /> Supprimer
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {sessions.length > limit && (
        <button type="button" className="row-action" onClick={() => setLimit((l) => l + 10)} style={{ marginTop: '10px' }}>
          Voir plus ({sessions.length - limit})
        </button>
      )}
    </div>
  )
}

export default WorkoutSessionHistory
