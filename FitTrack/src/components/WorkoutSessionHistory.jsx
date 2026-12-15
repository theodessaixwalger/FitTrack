import { useState, useEffect } from 'react'
import { CaretRight, Clock } from '@phosphor-icons/react'
import { getCompletedSessions, getSessionErrorMessage, groupSessionSets } from '../services/workoutSessionService'
import { formatSet } from '../utils/workoutFormat'

const pad = (n) => String(n).padStart(2, '0')

const formatSessionDuration = (secs) => {
  if (secs == null) return null
  const h = Math.floor(secs / 3600)
  const m = Math.round((secs % 3600) / 60)
  return h > 0 ? `${h} h ${pad(m)}` : `${m} min`
}

// Séances terminées uniquement : les séances en cours ou abandonnées n'apparaissent jamais ici
function WorkoutSessionHistory({ userId, refreshKey }) {
  const [sessions, setSessions] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [expanded, setExpanded] = useState(null)
  const [limit, setLimit] = useState(5)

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
  }, [userId, refreshKey])

  if (loading) return null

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
                    onClick={() => setExpanded(isOpen ? null : session.id)}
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
                          <div style={{ fontSize: '13px', color: group.kind === 'cardio' ? '#FF6B35' : 'var(--text-secondary)', fontWeight: 600 }}>
                            {group.sets.map(formatSet).join(' · ')}
                          </div>
                        </div>
                      ))}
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
