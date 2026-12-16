import { useState, useEffect } from 'react'
import { CaretRight, Clock, PencilSimple, Trash } from '@phosphor-icons/react'
import {
  deleteCompletedSession,
  getCompletedSessions,
  getSessionErrorMessage,
  groupSessionSets,
  updateCompletedSessionSets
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

const toSetValues = (set, v) =>
  set.kind === 'cardio' ? { duration_seconds: (Number(v.min) || 0) * 60 + (Number(v.sec) || 0) } : v

const inputStyle = { padding: '8px', textAlign: 'center' }

// Séances terminées uniquement : les séances en cours ou abandonnées n'apparaissent jamais ici
function WorkoutSessionHistory({ userId, refreshKey }) {
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [expanded, setExpanded] = useState(null)
  const [limit, setLimit] = useState(5)
  const [reloadKey, setReloadKey] = useState(0)
  const [editing, setEditing] = useState(null) // { sessionId, values: { [setId]: champs } }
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
    setEditing({ sessionId: session.id, values })
  }

  const updateField = (setId, field, value) =>
    setEditing((prev) => ({ ...prev, values: { ...prev.values, [setId]: { ...prev.values[setId], [field]: value } } }))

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

  const handleSave = (session) =>
    run(async () => {
      const edits = groupSessionSets(session)
        .flatMap((group) => group.sets)
        .map((set) => ({ set, values: toSetValues(set, editing.values[set.id]) }))
      await updateCompletedSessionSets(session, edits)
      setEditing(null)
      setReloadKey((k) => k + 1)
    })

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
                      {groups.map((group, i) => (
                        <div key={i} style={{ marginBottom: '8px' }}>
                          <div style={{ fontSize: '13px', fontWeight: 700 }}>{group.exercise_name}</div>
                          {editing?.sessionId === session.id ? (
                            group.sets.map((set) => {
                              const v = editing.values[set.id]
                              return (
                                <div key={set.id} style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '6px' }}>
                                  <span style={{ width: '22px', fontSize: '12px', fontWeight: 700, color: 'var(--text-secondary)' }}>{set.set_number}</span>
                                  {set.kind === 'cardio' ? (
                                    <>
                                      <input className="input" type="number" inputMode="numeric" min="0" aria-label={`Minutes, série ${set.set_number}`}
                                        value={v.min} onChange={(e) => updateField(set.id, 'min', e.target.value)} style={{ ...inputStyle, width: '60px' }} />
                                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>min</span>
                                      <input className="input" type="number" inputMode="numeric" min="0" max="59" aria-label={`Secondes, série ${set.set_number}`}
                                        value={v.sec} onChange={(e) => updateField(set.id, 'sec', e.target.value)} style={{ ...inputStyle, width: '60px' }} />
                                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>s</span>
                                    </>
                                  ) : (
                                    <>
                                      <input className="input" type="number" inputMode="numeric" min="1" aria-label={`Répétitions, série ${set.set_number}`}
                                        value={v.reps} onChange={(e) => updateField(set.id, 'reps', e.target.value)} style={{ ...inputStyle, width: '56px' }} />
                                      <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>×</span>
                                      <input className="input" type="number" inputMode="decimal" min="0" step="0.25" aria-label={`Charge, série ${set.set_number}`}
                                        value={v.weight} placeholder="PDC" onChange={(e) => updateField(set.id, 'weight', e.target.value)} style={{ ...inputStyle, width: '68px' }} />
                                      <select className="input" aria-label={`Unité, série ${set.set_number}`}
                                        value={v.weight_unit} onChange={(e) => updateField(set.id, 'weight_unit', e.target.value)} style={{ width: '62px', padding: '8px 4px' }}>
                                        <option value="kg">kg</option>
                                        <option value="lbs">lbs</option>
                                      </select>
                                    </>
                                  )}
                                </div>
                              )
                            })
                          ) : (
                            <div style={{ fontSize: '13px', color: group.kind === 'cardio' ? '#FF6B35' : 'var(--text-secondary)', fontWeight: 600 }}>
                              {group.sets.map(formatSet).join(' · ')}
                            </div>
                          )}
                        </div>
                      ))}

                      {actionError && (
                        <div role="alert" style={{ fontSize: '13px', color: 'var(--danger)', fontWeight: 600, margin: '8px 0' }}>
                          {actionError}
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                        {editing?.sessionId === session.id ? (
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
