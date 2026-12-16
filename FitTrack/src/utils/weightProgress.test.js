import { describe, expect, it } from 'vitest'
import { interpretWeightChange, isSameWeight, validateBodyWeight } from './weightProgress.js'

describe('interpretWeightChange', () => {
  it.each([
    ['lose_weight', -1.5, 'aligned'],
    ['lose_weight', 0.8, 'opposite'],
    ['gain_muscle', 0.8, 'aligned'],
    ['gain_muscle', -1.5, 'opposite'],
    ['recomp', 2, 'neutral'],
    ['recomp', -2, 'neutral'],
    ['get_fit', 3, 'neutral'],
    ['get_fit', -3, 'neutral'],
    [undefined, 3, 'neutral'],
    ['', -3, 'neutral'],
    ['objectif_inconnu', 3, 'neutral']
  ])('%s, variation %s → %s', (goal, change, tone) => {
    expect(interpretWeightChange(change, goal).tone).toBe(tone)
  })

  it('une variation nulle est stable, quel que soit l’objectif', () => {
    for (const goal of ['lose_weight', 'gain_muscle', 'maintain', 'recomp', 'get_fit', undefined]) {
      expect(interpretWeightChange(0, goal)).toMatchObject({ tone: 'stable', label: 'Stable', direction: 'flat' })
    }
  })

  it('maintien : stable entre -1 et +1 kg inclus, neutre au-delà', () => {
    expect(interpretWeightChange(1, 'maintain').tone).toBe('stable')
    expect(interpretWeightChange(-1, 'maintain').tone).toBe('stable')
    expect(interpretWeightChange(0.4, 'maintain').label).toBe('Stable')
    expect(interpretWeightChange(1.1, 'maintain').tone).toBe('neutral')
    expect(interpretWeightChange(-1.1, 'maintain').tone).toBe('neutral')
  })

  it('décimales : les erreurs d’arrondi flottant ne changent pas la lecture', () => {
    expect(interpretWeightChange(71 - 70, 'maintain').tone).toBe('stable') // 1 exactement
    expect(interpretWeightChange(70.1 - 70, 'lose_weight').direction).toBe('up')
    expect(interpretWeightChange(0.1 + 0.2 - 0.3, 'lose_weight').tone).toBe('stable') // 5.5e-17
    expect(interpretWeightChange(-0.25, 'lose_weight').tone).toBe('aligned')
  })

  it('prise de masse : parle de poids, jamais de muscle mesuré', () => {
    expect(interpretWeightChange(1, 'gain_muscle').label).not.toMatch(/muscle/i)
    expect(interpretWeightChange(-1, 'gain_muscle').label).not.toMatch(/muscle/i)
  })
})

describe('validateBodyWeight', () => {
  it('accepte la plage 30–300 kg, virgule décimale comprise', () => {
    expect(validateBodyWeight('30')).toEqual({ kg: 30 })
    expect(validateBodyWeight(300)).toEqual({ kg: 300 })
    expect(validateBodyWeight('72,5')).toEqual({ kg: 72.5 })
  })

  it.each([[''], ['  '], ['abc'], [null], [undefined], [NaN], [Infinity]])('refuse une valeur non numérique (%s)', (v) => {
    expect(validateBodyWeight(v).error).toMatch(/nombre/)
  })

  it('refuse zéro, négatif et hors plage', () => {
    expect(validateBodyWeight(0).error).toMatch(/supérieur à zéro/)
    expect(validateBodyWeight(-70).error).toMatch(/supérieur à zéro/)
    expect(validateBodyWeight(29.99).error).toMatch(/30 et 300 kg/)
    expect(validateBodyWeight(300.01).error).toMatch(/30 et 300 kg/)
  })

  it('en livres : même plage physique, résultat converti en kg', () => {
    expect(validateBodyWeight(176.37, 'lb').kg).toBeCloseTo(80, 1)
    expect(validateBodyWeight(66, 'lb').error).toMatch(/67 et 661 lb/) // 29,9 kg
    expect(validateBodyWeight(67, 'lb').kg).toBeCloseTo(30.39, 2)
    expect(validateBodyWeight(662, 'lb').error).toMatch(/lb/) // 300,3 kg
    expect(validateBodyWeight(150, 'kg').kg).toBe(150) // 150 kg ≠ 150 lb
  })
})

describe('isSameWeight', () => {
  it('compare au centième, texte ou nombre', () => {
    expect(isSameWeight('80', 80)).toBe(true)
    expect(isSameWeight('80.10', 80.1)).toBe(true)
    expect(isSameWeight(80.1, 80.2)).toBe(false)
    expect(isSameWeight(80, null)).toBe(false)
  })
})
