import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDaysToDateKey, getDayIndexFromDateKey, getLocalDateKey } from './dateUtils.js'

process.env.TZ = 'Europe/Paris'

describe('getLocalDateKey', () => {
  afterEach(() => vi.useRealTimers())

  it('formate la date locale en YYYY-MM-DD', () => {
    expect(getLocalDateKey(new Date(2026, 0, 5, 12))).toBe('2026-01-05')
  })

  it('donne le jour local après minuit, là où UTC est encore la veille', () => {
    const d = new Date('2026-07-14T22:30:00Z') // 00:30 à Paris (UTC+2)
    expect(d.toISOString().slice(0, 10)).toBe('2026-07-14')
    expect(getLocalDateKey(d)).toBe('2026-07-15')
  })

  it("utilise l'heure courante par défaut", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-31T23:30:00Z')) // 00:30 le 1er janvier à Paris
    expect(getLocalDateKey()).toBe('2027-01-01')
  })
})

describe('addDaysToDateKey', () => {
  it('passe au jour, au mois et à l’année suivants', () => {
    expect(addDaysToDateKey('2026-03-10', 1)).toBe('2026-03-11')
    expect(addDaysToDateKey('2026-04-30', 1)).toBe('2026-05-01')
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDaysToDateKey('2028-02-28', 1)).toBe('2028-02-29') // bissextile
  })

  it('retire des jours, y compris à travers mois et année', () => {
    expect(addDaysToDateKey('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysToDateKey('2027-01-01', -1)).toBe('2026-12-31')
    expect(addDaysToDateKey('2026-01-03', -10)).toBe('2025-12-24')
    expect(addDaysToDateKey('2026-06-15', 0)).toBe('2026-06-15')
  })

  it('ajoute plusieurs jours', () => {
    expect(addDaysToDateKey('2026-01-25', 40)).toBe('2026-03-06')
  })

  it("n'est pas perturbé par les changements d'heure", () => {
    // Heure d'été 2026 : 29 mars ; heure d'hiver : 25 octobre
    expect(addDaysToDateKey('2026-03-28', 1)).toBe('2026-03-29')
    expect(addDaysToDateKey('2026-03-29', 1)).toBe('2026-03-30')
    expect(addDaysToDateKey('2026-03-30', -2)).toBe('2026-03-28')
    expect(addDaysToDateKey('2026-10-24', 1)).toBe('2026-10-25')
    expect(addDaysToDateKey('2026-10-25', 1)).toBe('2026-10-26')
    expect(addDaysToDateKey('2026-10-26', -2)).toBe('2026-10-24')
    expect(addDaysToDateKey('2026-01-01', 365)).toBe('2027-01-01')
  })
})

describe('getDayIndexFromDateKey', () => {
  it('suit la convention 0 = dimanche … 6 = samedi', () => {
    expect(getDayIndexFromDateKey('2026-12-13')).toBe(0) // dimanche
    expect(getDayIndexFromDateKey('2026-12-14')).toBe(1) // lundi
    expect(getDayIndexFromDateKey('2026-12-19')).toBe(6) // samedi
    expect(getDayIndexFromDateKey('2026-03-29')).toBe(0) // jour du passage à l'heure d'été
  })
})
