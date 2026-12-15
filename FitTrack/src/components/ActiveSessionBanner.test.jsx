import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import ActiveSessionBanner from './ActiveSessionBanner.jsx'

vi.mock('../config/supabase', () => ({ supabase: {} }))

const render = (props) => renderToStaticMarkup(<ActiveSessionBanner onResume={() => {}} onAbandon={() => {}} {...props} />)

describe('ActiveSessionBanner', () => {
  it('propose de reprendre ou abandonner une séance dont le programme a disparu', () => {
    const html = render({
      session: { id: 's1', started_at: '2026-12-15T17:00:00Z', plan: { program_name: 'PPL', day_name: 'Push', exercises: [] }, program_id: 'supprimé' }
    })
    expect(html).toContain('Séance en cours')
    expect(html).toContain('Push · PPL')
    expect(html).toContain('Reprendre la séance')
    expect(html).toContain('Abandonner')
  })

  it("affiche un message explicite quand la migration n'est pas appliquée", () => {
    const html = render({ error: { code: 'PGRST205', message: "Could not find the table 'public.workout_sessions'" } })
    expect(html).toContain('role="alert"')
    expect(html).toContain('pas encore configuré dans Supabase')
    expect(html).not.toContain('Could not find the table') // pas d'erreur technique brute
  })

  it('affiche un message de connexion, distinct, pour une coupure réseau', () => {
    const html = render({ error: { message: 'TypeError: Failed to fetch', code: '' } })
    expect(html).toContain('Connexion impossible')
    expect(html).not.toContain('configuré dans Supabase')
  })

  it("n'affiche rien sans séance ni erreur", () => {
    expect(render({ session: null })).toBe('')
  })
})
