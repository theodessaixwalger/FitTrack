import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import WorkoutSessionModal from './WorkoutSessionModal.jsx'

vi.mock('../config/supabase', () => ({ supabase: {} }))

const plan = {
  day_name: 'Push',
  exercises: [{ position: 0, exercise_name: 'Développé couché', kind: 'strength', sets: [{ set_number: 1, reps: 10, weight: 60, weight_unit: 'kg' }] }]
}
const benchSet = { id: 'a', exercise_position: 0, exercise_name: 'Développé couché', kind: 'strength', set_number: 1, status: 'done', reps: 10, weight: 60, weight_unit: 'kg' }
// Exercice oublié, ajouté après la fin de séance : absent du programme figé
const pullUpSet = { id: 'b', exercise_position: 1, exercise_name: 'Tractions', kind: 'strength', set_number: 1, status: 'done', reps: 6, weight: null, weight_unit: null }

const render = (session) => renderToStaticMarkup(
  <WorkoutSessionModal session={session} onSessionChange={() => {}} onClose={() => {}} onCompleted={() => {}} onAbandoned={() => {}} />
)

describe('WorkoutSessionModal', () => {
  it('séance en cours : terminer ou abandonner, et ajouter un exercice', () => {
    const html = render({ id: 's1', status: 'in_progress', started_at: '2026-12-16T17:00:00Z', plan, workout_session_sets: [benchSet] })
    expect(html).toContain('Terminer la séance')
    expect(html).toContain('Abandonner la séance')
    expect(html).toContain('Ajouter un exercice')
  })

  it('séance terminée rouverte : mode modification, sans terminer ni abandonner', () => {
    const html = render({
      id: 's2', status: 'completed', started_at: '2026-12-16T17:00:00Z', completed_at: '2026-12-16T18:00:00Z', plan, workout_session_sets: [benchSet]
    })
    expect(html).toContain('Modifier · Push')
    expect(html).toContain('Fermer')
    expect(html).toContain('Ajouter un exercice')
    expect(html).not.toContain('Terminer la séance')
    expect(html).not.toContain('Abandonner la séance')
    expect(html).not.toContain('Passer')
  })

  it('affiche un exercice enregistré hors programme', () => {
    const html = render({
      id: 's3', status: 'completed', started_at: '2026-12-16T17:00:00Z', completed_at: '2026-12-16T18:00:00Z', plan, workout_session_sets: [benchSet, pullUpSet]
    })
    expect(html).toContain('Développé couché')
    expect(html).toContain('Tractions')
    expect(html.indexOf('Développé couché')).toBeLessThan(html.indexOf('Tractions'))
  })
})
