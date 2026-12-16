import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { FITNESS_GOALS, getFitnessGoalLabel, getFitnessGoalOptions } from './fitnessGoals.js'

// Même rendu que le sélecteur de la fiche profil
const renderSelect = (value) =>
  renderToStaticMarkup(
    <select value={value} onChange={() => {}}>
      <option value="">Sélectionner...</option>
      {getFitnessGoalOptions(value).map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
    </select>
  )

describe('objectifs', () => {
  it('quatre valeurs canoniques partagées par onboarding et profil', () => {
    expect(FITNESS_GOALS.map((g) => g.value)).toEqual(['lose_weight', 'gain_muscle', 'maintain', 'recomp'])
  })

  it('un profil en recomp affiche son objectif, pas « Sélectionner... »', () => {
    const html = renderSelect('recomp')
    expect(html).toContain('<option value="recomp" selected="">Recomposition</option>')
    expect(html).not.toContain('<option value="" selected="">')
  })

  it('un ancien profil get_fit garde sa valeur et son libellé, sans conversion', () => {
    const html = renderSelect('get_fit')
    expect(html).toContain('<option value="get_fit" selected="">Remise en forme</option>')
    expect(getFitnessGoalLabel('get_fit')).toBe('Remise en forme')
  })

  it("get_fit n'est pas proposé aux autres profils", () => {
    expect(getFitnessGoalOptions('maintain').map((g) => g.value)).not.toContain('get_fit')
    expect(getFitnessGoalOptions('').map((g) => g.value)).not.toContain('get_fit')
  })

  it('une valeur inconnue reste sélectionnée telle quelle', () => {
    expect(renderSelect('autre')).toContain('<option value="autre" selected="">autre</option>')
  })
})
