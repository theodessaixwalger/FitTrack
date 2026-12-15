import { useState, useEffect } from 'react'
import { X, TrendUp, CaretDown, CaretUp, Fire, Barbell, Lightning, Target, WarningCircle } from '@phosphor-icons/react'
import { getExerciseHistory, suggestFromStrengthSeries } from '../services/exerciceService'
import { getCompletedSessions, getExercisePerformances, getSessionErrorMessage, getStrengthSeries } from '../services/workoutSessionService'
import { formatSet } from '../utils/workoutFormat'
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'

// Le service renvoie un nom d'icone ; la resolution se fait ici pour
// qu'il n'ait pas a dependre de React.
const SUGGESTION_ICONS = { Fire, Barbell, Lightning, Target }

const EMPTY_STATS = { max: 0, min: 0, avg: 0, trend: 0 }

// Statistiques sur la charge max de chaque séance terminée, dans une seule unité
function computeStats(series) {
  const weights = series.sessions.map(s => s.topWeight)
  if (weights.length === 0) return EMPTY_STATS
  const max = Math.max(...weights)
  const min = Math.min(...weights)
  const avg = weights.reduce((a, b) => a + b, 0) / weights.length
  // Tendance : 3 dernières séances vs 3 précédentes
  if (weights.length >= 6) {
    const recent = weights.slice(0, 3).reduce((a, b) => a + b, 0) / 3
    const previous = weights.slice(3, 6).reduce((a, b) => a + b, 0) / 3
    return { max, min, avg, trend: ((recent - previous) / previous) * 100 }
  }
  return { max, min, avg, trend: 0 }
}

const formatSessionDate = (iso) =>
  new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })

function ExerciseHistoryModal({ isOpen, onClose, userId, exerciseName }) {
  const [performances, setPerformances] = useState([])
  const [series, setSeries] = useState({ unit: null, sessions: [], excludedSessions: 0 })
  const [legacy, setLegacy] = useState([])
  const [displayLimit, setDisplayLimit] = useState(5)
  const [showLegacy, setShowLegacy] = useState(false)
  const [stats, setStats] = useState(EMPTY_STATS)
  const [suggestion, setSuggestion] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (isOpen && userId && exerciseName) {
      loadHistory()
    }
  }, [isOpen, userId, exerciseName])

  const loadHistory = async () => {
    setLoading(true)
    setLoadError(null)
    setShowLegacy(false)
    setDisplayLimit(5)
    const [sessionsResult, legacyResult] = await Promise.allSettled([
      getCompletedSessions(userId),
      getExerciseHistory(userId, exerciseName, 50)
    ])

    if (sessionsResult.status === 'fulfilled') {
      const perfs = getExercisePerformances(sessionsResult.value, exerciseName)
      const strength = getStrengthSeries(perfs)
      setPerformances(perfs)
      setSeries(strength)
      setStats(computeStats(strength))
      setSuggestion(suggestFromStrengthSeries(strength))
    } else {
      console.error('Erreur chargement séances:', sessionsResult.reason)
      setPerformances([])
      setSeries({ unit: null, sessions: [], excludedSessions: 0 })
      setStats(EMPTY_STATS)
      setSuggestion(null)
      setLoadError(sessionsResult.reason)
    }

    if (legacyResult.status === 'fulfilled') {
      setLegacy(legacyResult.value)
    } else {
      console.error('Erreur chargement ancien historique:', legacyResult.reason)
      setLegacy([])
    }
    setLoading(false)
  }

  if (!isOpen) return null

  const displayedHistory = performances.slice(0, displayLimit)
  const hasMore = performances.length > displayLimit
  const unit = series.unit

  const chartData = series.sessions.slice(0, 20).map(s => ({
    date: new Date(s.completedAt).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' }),
    weight: s.topWeight
  })).reverse()

  const formatStat = (v) => (v % 1 === 0 ? v : v.toFixed(2))

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div 
        className="modal-content" 
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: "900px",
          width: "90%",
          maxHeight: "90vh",
          overflow: "auto"
        }}
      >
        <div className="modal-header">
          <h2>📊 Historique - {exerciseName}</h2>
          <button className="modal-close" onClick={onClose}>
            <X weight="bold" size={24} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: "24px" }}>
          {loading ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <div className="spinner" />
              <p style={{ marginTop: '16px', color: 'var(--text-secondary)' }}>Chargement...</p>
            </div>
          ) : performances.length === 0 && legacy.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px' }}>
              <p style={{ fontSize: '18px', color: 'var(--text-secondary)' }}>
                {loadError ? getSessionErrorMessage(loadError) : 'Aucune séance terminée pour cet exercice'}
              </p>
              <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginTop: '8px' }}>
                Démarre une séance depuis ton programme et valide tes séries pour suivre ta progression
              </p>
            </div>
          ) : (
            <>
              {loadError && (
                <p role="alert" style={{ fontSize: '14px', color: 'var(--danger)', marginBottom: '16px', fontWeight: 600 }}>
                  Impossible de charger les séances terminées. {getSessionErrorMessage(loadError)}
                </p>
              )}

              {/* Statistiques : séances terminées, charges en {unit} uniquement */}
              {series.sessions.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px', marginBottom: '32px' }}>
                <div className="stat-card" style={{ padding: '20px' }}>
                  <div className="stat-label">Max</div>
                  <div className="stat-value" style={{ fontSize: '28px' }}>
                    {formatStat(stats.max)} {unit}
                  </div>
                </div>
                <div className="stat-card" style={{ padding: '20px' }}>
                  <div className="stat-label">Min</div>
                  <div className="stat-value" style={{ fontSize: '28px' }}>
                    {formatStat(stats.min)} {unit}
                  </div>
                </div>
                <div className="stat-card" style={{ padding: '20px' }}>
                  <div className="stat-label">Moyenne</div>
                  <div className="stat-value" style={{ fontSize: '28px' }}>{stats.avg.toFixed(1)} {unit}</div>
                </div>
                <div className="stat-card" style={{ padding: '20px' }}>
                  <div className="stat-label">Tendance</div>
                  <div className="stat-value" style={{ color: stats.trend >= 0 ? 'var(--success)' : 'var(--error)', fontSize: '28px' }}>
                    {stats.trend >= 0 ? '+' : ''}{stats.trend.toFixed(1)}%
                  </div>
                </div>
              </div>
              )}

              {/* Suggestion intelligente */}
              {suggestion && (
                <div style={{
                  padding: '16px',
                  borderRadius: '12px',
                  background: `${suggestion.color}15`,
                  border: `2px solid ${suggestion.color}`,
                  marginBottom: '24px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'start', gap: '12px' }}>
                    {(() => {
                      const SuggestionIcon = SUGGESTION_ICONS[suggestion.icon] || TrendUp
                      return <SuggestionIcon size={24} color={suggestion.color} style={{ flexShrink: 0, marginTop: '2px' }} />
                    })()}
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: '700', fontSize: '18px', marginBottom: '8px', color: suggestion.color }}>
                        Suggestion : {suggestion.weight} {suggestion.unit}
                      </div>
                      <div style={{ fontSize: '14px', lineHeight: '1.5', marginBottom: '8px' }}>
                        {suggestion.reason}
                      </div>
                      <div style={{ fontSize: '12px', lineHeight: '1.5', marginBottom: '12px', color: 'var(--text-secondary)' }}>
                        {suggestion.basis}
                      </div>
                      <div style={{ 
                        display: 'flex', 
                        gap: '16px', 
                        fontSize: '12px', 
                        color: 'var(--text-secondary)',
                        paddingTop: '12px',
                        borderTop: '1px solid var(--border)'
                      }}>
                        <span>📊 Taux de réussite : {suggestion.successRate.toFixed(0)}%</span>
                        <span>📈 Tendance : {suggestion.trend >= 0 ? '+' : ''}{suggestion.trend.toFixed(1)}%</span>
                        <span>🎯 Basé sur {suggestion.sessionsAnalyzed} séances terminées</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Graphique */}
              {chartData.length > 0 && (
                <div style={{ marginBottom: "32px" }}>
                  <h3 style={{ marginBottom: "20px", fontSize: "18px", fontWeight: "700" }}>Évolution de la charge max ({unit})</h3>
                  <div style={{ 
                    padding: "24px", 
                    borderRadius: "16px", 
                    background: "var(--surface-elevated)",
                    border: "1px solid var(--border)"
                  }}>
                    <ResponsiveContainer width="100%" height={350}>
                      <LineChart data={chartData} margin={{ top: 10, right: 10, left: 0, bottom: 10 }}>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          stroke="var(--border)"
                          vertical={false}
                        />
                        <XAxis
                          dataKey="date"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: 'var(--text-tertiary)', fontSize: 11, fontWeight: 600 }}
                          dy={6}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: 'var(--text-tertiary)', fontSize: 11, fontWeight: 600 }}
                          width={44}
                        />
                        <Tooltip
                          contentStyle={{
                            background: 'var(--surface-elevated)',
                            border: '1px solid var(--accent-line)',
                            borderRadius: 'var(--r-md)',
                            padding: '11px 14px',
                            boxShadow: 'var(--shadow-lg)'
                          }}
                          labelStyle={{
                            fontWeight: '700',
                            fontSize: '11px',
                            textTransform: 'uppercase',
                            letterSpacing: '0.6px',
                            color: 'var(--text-tertiary)',
                            marginBottom: '5px'
                          }}
                          itemStyle={{ color: 'var(--accent)', fontWeight: '800' }}
                          cursor={{ stroke: 'var(--accent-line)', strokeWidth: 1, strokeDasharray: '4 4' }}
                        />
                        <Line
                          type="monotone"
                          dataKey="weight"
                          stroke="var(--accent)"
                          strokeWidth={3}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          dot={{ r: 4, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 2 }}
                          activeDot={{ r: 7, fill: 'var(--accent)', stroke: 'var(--bg)', strokeWidth: 3 }}
                          animationDuration={600}
                          animationEasing="ease-out"
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Séances terminées */}
              {performances.length > 0 && (
              <div>
                <h3 style={{ marginBottom: '16px', fontSize: '16px', fontWeight: '700' }}>
                  Séances terminées ({performances.length})
                </h3>
                {displayedHistory.map((entry, index) => (
                  <div key={entry.sessionId} style={{
                    padding: '16px',
                    borderRadius: '12px',
                    background: index === 0 ? 'var(--surface-elevated)' : 'transparent',
                    border: index === 0 ? '2px solid var(--primary)' : '1px solid var(--border)',
                    marginBottom: '12px'
                  }}>
                    <div style={{
                      fontWeight: '600',
                      marginBottom: '6px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      flexWrap: 'wrap'
                    }}>
                      {formatSessionDate(entry.completedAt)}
                      {entry.durationSeconds != null && (
                        <span style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                          · {Math.round(entry.durationSeconds / 60)} min
                        </span>
                      )}
                      {index === 0 && (
                        <span style={{
                          fontSize: '10px',
                          padding: '2px 8px',
                          borderRadius: '4px',
                          background: 'var(--primary)',
                          color: 'var(--ink)',
                          fontWeight: '700'
                        }}>
                          DERNIÈRE
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '14px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                      {entry.sets.map((set, i) => (
                        <div key={set.id ?? i}>Série {i + 1} : {formatSet(set)}</div>
                      ))}
                    </div>
                  </div>
                ))}

                {hasMore && (
                  <button
                    onClick={() => setDisplayLimit(prev => prev + 10)}
                    style={{
                      width: '100%',
                      padding: '12px',
                      borderRadius: '8px',
                      border: '2px dashed var(--border)',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      fontSize: '14px',
                      fontWeight: '600',
                      marginTop: '8px'
                    }}
                  >
                    <CaretDown weight="bold" size={20} />
                    Voir plus ({performances.length - displayLimit} restantes)
                  </button>
                )}

                {displayLimit > 5 && (
                  <button
                    onClick={() => setDisplayLimit(5)}
                    style={{
                      width: '100%',
                      padding: '12px',
                      borderRadius: '8px',
                      border: '2px dashed var(--border)',
                      background: 'transparent',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      fontSize: '14px',
                      fontWeight: '600',
                      marginTop: '8px'
                    }}
                  >
                    <CaretUp weight="bold" size={20} />
                    Voir moins
                  </button>
                )}
              </div>
              )}

              {/* Ancien historique : conservé, mais jamais utilisé pour les statistiques ni les suggestions */}
              {legacy.length > 0 && (
                <div style={{ marginTop: '24px' }}>
                  <button
                    type="button"
                    onClick={() => setShowLegacy(v => !v)}
                    aria-expanded={showLegacy}
                    className="row-action"
                  >
                    <WarningCircle size={15} />
                    Ancien historique ({legacy.length}) — origine non vérifiée
                    {showLegacy ? <CaretUp size={14} /> : <CaretDown size={14} />}
                  </button>
                  {showLegacy && (
                    <div style={{ marginTop: '12px' }}>
                      <p style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginBottom: '12px', lineHeight: 1.5 }}>
                        Ces entrées datent d'avant le suivi des séances. Certaines ont pu être créées
                        en ajoutant un exercice au programme, sans entraînement réel : elles ne sont
                        prises en compte ni dans les statistiques ni dans les suggestions.
                      </p>
                      {legacy.map(entry => (
                        <div key={entry.id} style={{
                          padding: '10px 12px',
                          borderRadius: '10px',
                          border: '1px dashed var(--border)',
                          marginBottom: '8px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontSize: '13px',
                          color: 'var(--text-secondary)'
                        }}>
                          <span>
                            {new Date(entry.performed_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                            {' · '}{entry.sets} × {entry.reps}
                          </span>
                          <span style={{ fontWeight: 700 }}>
                            {entry.weight != null ? `${parseFloat(entry.weight)} ${entry.weight_unit ?? ''}` : '—'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default ExerciseHistoryModal
