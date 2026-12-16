import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import ProgressChart, { WeightTooltip } from './ProgressChart.jsx'

const entry = (weight, recorded_at) => ({ id: recorded_at, weight, recorded_at })
const render = (props) => renderToStaticMarkup(<ProgressChart targetWeight={75} {...props} />)

describe('WeightTooltip', () => {
  it("affiche le poids de la pesée, même quand la ligne d'objectif est en premier", () => {
    const point = { date: '15 déc.', fullDate: '15 décembre 2026', value: 80.2, target: 75 }
    const html = renderToStaticMarkup(
      <WeightTooltip active payload={[
        { dataKey: 'target', value: 75, payload: point },
        { dataKey: 'value', value: 80.2, payload: point }
      ]} />
    )
    expect(html).toContain('margin:0">80.2 kg</p>') // valeur principale = pesée, pas objectif
    expect(html).toContain('Objectif: 75 kg')
  })

  it('ne rend rien hors survol ou sans série de poids', () => {
    expect(renderToStaticMarkup(<WeightTooltip active={false} payload={[]} />)).toBe('')
    expect(renderToStaticMarkup(<WeightTooltip active payload={[{ dataKey: 'target', value: 75, payload: {} }]} />)).toBe('')
  })
})

describe('ProgressChart', () => {
  it('affiche le poids actuel dès une seule pesée', () => {
    const html = render({ data: [entry(80.25, '2026-12-14T19:30:00Z')], goal: 'lose_weight' })
    expect(html).toContain('Poids actuel')
    expect(html).toContain('80.3 kg')
    expect(html).toContain('Une seule pesée sur la période')
  })

  it('affiche une évolution nulle comme stable', () => {
    const html = render({ data: [entry(80, '2026-12-01T08:00:00Z'), entry('80.00', '2026-12-10T08:00:00Z')], goal: 'lose_weight' })
    expect(html).toContain('0.0 kg')
    expect(html).toContain('Stable')
    expect(html).not.toContain('var(--danger)')
  })

  it('une hausse en prise de masse est dans le sens de l’objectif, sans rouge', () => {
    const html = render({ data: [entry(70, '2026-12-01T08:00:00Z'), entry(71.5, '2026-12-10T08:00:00Z')], goal: 'gain_muscle' })
    expect(html).toContain('+1.5 kg')
    expect(html).toContain("dans le sens de l&#x27;objectif")
    expect(html).toContain('var(--success)')
    expect(html).not.toContain('var(--danger)')
  })

  it('une baisse en recomposition reste neutre', () => {
    const html = render({ data: [entry(80, '2026-12-01T08:00:00Z'), entry(78, '2026-12-10T08:00:00Z')], goal: 'recomp' })
    expect(html).toContain('−2.0 kg')
    expect(html).toContain('Baisse')
    expect(html).not.toContain('var(--success)')
  })

  it('sans pesée, affiche l’état vide', () => {
    expect(render({ data: [] })).toContain('Aucune donnée disponible')
  })
})
