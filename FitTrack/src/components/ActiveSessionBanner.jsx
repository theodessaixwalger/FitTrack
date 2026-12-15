import { Play, Trash, WarningCircle } from '@phosphor-icons/react'
import { getSessionErrorMessage } from '../services/workoutSessionService'

const formatStart = (iso) =>
  new Date(iso).toLocaleString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

// Séance en cours, affichée d'après sa seule photographie : le programme d'origine peut ne plus exister
function ActiveSessionBanner({ session, error, busy, onResume, onAbandon }) {
  if (error) {
    return (
      <div className="section">
        <div role="alert" style={{
          display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '14px 16px',
          borderRadius: '16px', border: '1px solid var(--warning)', background: 'var(--surface)',
          color: 'var(--text-primary)', fontSize: '13px', fontWeight: 600, lineHeight: 1.5
        }}>
          <WarningCircle size={18} color="var(--warning)" style={{ flexShrink: 0, marginTop: '1px' }} />
          <span>{getSessionErrorMessage(error)}</span>
        </div>
      </div>
    )
  }

  if (!session) return null

  return (
    <div className="section">
      <div className="card" style={{ padding: '14px 16px', border: '1px solid var(--accent-line)' }}>
        <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>
          Séance en cours
        </div>
        <div style={{ fontSize: '15px', fontWeight: 700, marginTop: '4px' }}>
          {session.plan?.day_name || 'Séance'}
          {session.plan?.program_name ? ` · ${session.plan.program_name}` : ''}
        </div>
        <div style={{ fontSize: '12px', color: 'var(--text-secondary)', fontWeight: 600, marginTop: '2px' }}>
          Commencée {formatStart(session.started_at)}
        </div>
        <div style={{ display: 'flex', gap: '10px', marginTop: '12px', alignItems: 'center' }}>
          <button className="btn" onClick={onResume} disabled={busy} style={{ flex: 1 }}>
            <Play weight="fill" size={18} />
            Reprendre la séance
          </button>
          <button className="row-action is-danger" onClick={onAbandon} disabled={busy}>
            <Trash size={14} /> Abandonner
          </button>
        </div>
      </div>
    </div>
  )
}

export default ActiveSessionBanner
