import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __fake as fake } from '../config/supabase'
import {
  deleteWeightProgress,
  getLatestWeight,
  getWeightProgress,
  resolveCurrentWeight,
  saveWeightProgress
} from './progressService.js'
import { saveProfileEdits } from './profileService.js'

// Fuseau en avance sur UTC : le jour local et le jour UTC diffèrent une partie de la journée
process.env.TZ = 'Pacific/Auckland'

vi.mock('../config/supabase', async () => {
  const { createFakeSupabase } = await import('../test/fakeSupabase.js')
  const fake = createFakeSupabase()
  return { supabase: fake.client, __fake: fake }
})

const USER = 'user-1'
const at = (y, m, d, h = 8, min = 0) => new Date(y, m - 1, d, h, min).toISOString()
const weighIn = (id, weight, recorded_at, user_id = USER) => ({ id, user_id, weight, notes: '', recorded_at })
const profileWeight = () => fake.rowsOf('user_profiles').find((p) => p.user_id === USER)?.current_weight

beforeEach(() => {
  fake.reset()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake.rowsOf('user_profiles').push({ user_id: USER, first_name: 'A', last_name: 'B', current_weight: 80, height: 180 })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('saveWeightProgress', () => {
  it('ajoute la pesée datée de maintenant et synchronise le poids du profil', async () => {
    const result = await saveWeightProgress(78.4, 'matin')
    expect(result.profileSynced).toBe(true)
    expect(result.entry).toMatchObject({ user_id: USER, weight: 78.4, notes: 'matin' })
    expect(Date.now() - new Date(result.entry.recorded_at)).toBeLessThan(5000)
    expect(profileWeight()).toBe(78.4)
  })

  it("signale l'échec de synchronisation sans perdre la pesée, qui reste prioritaire", async () => {
    fake.failNext('user_profiles', 'update')
    const result = await saveWeightProgress(77)
    expect(result.profileSynced).toBe(false)
    expect(result.syncError).toBeTruthy()
    expect(fake.rowsOf('weight_progress')).toHaveLength(1)
    expect(profileWeight()).toBe(80) // copie obsolète…
    const latest = await getLatestWeight()
    expect(resolveCurrentWeight(latest, { current_weight: 80 })).toBe(77) // …mais l'affichage suit la pesée
  })

  it("n'écrit rien si l'insertion échoue", async () => {
    fake.failNext('weight_progress', 'insert')
    await expect(saveWeightProgress(77)).rejects.toBeTruthy()
    expect(fake.rowsOf('weight_progress')).toHaveLength(0)
    expect(fake.calls.some((c) => c.table === 'user_profiles' && c.op === 'update')).toBe(false)
  })

  it.each([[0], [-70], ['abc'], [''], [29.9], [300.1], [NaN]])('refuse la valeur %s sans rien écrire', async (value) => {
    await expect(saveWeightProgress(value)).rejects.toThrow(/poids/i)
    expect(fake.rowsOf('weight_progress')).toHaveLength(0)
  })
})

describe('getLatestWeight / resolveCurrentWeight', () => {
  it('sans aucune pesée, renvoie null et le poids du profil prend le relais', async () => {
    expect(await getLatestWeight()).toBeNull()
    expect(resolveCurrentWeight(null, { current_weight: 80 })).toBe(80)
    expect(resolveCurrentWeight(null, { current_weight: '' })).toBeNull()
    expect(resolveCurrentWeight(null, null)).toBeNull()
  })

  it('plusieurs pesées le même jour : la plus récente par horodatage gagne', async () => {
    fake.rowsOf('weight_progress').push(
      weighIn('w1', 79, at(2026, 12, 15, 20)),
      weighIn('w2', 78, at(2026, 12, 15, 7)),
      weighIn('w3', 81, at(2026, 12, 14, 22))
    )
    expect((await getLatestWeight()).id).toBe('w1')
  })

  it("égalité exacte d'horodatage : l'identifiant départage", async () => {
    const same = at(2026, 12, 15, 7)
    fake.rowsOf('weight_progress').push(weighIn('a', 79, same), weighIn('b', 78, same))
    expect((await getLatestWeight()).id).toBe('b')
  })

  it("ignore les pesées d'un autre utilisateur", async () => {
    fake.rowsOf('weight_progress').push(weighIn('x', 99, at(2026, 12, 15, 9), 'user-2'))
    expect(await getLatestWeight()).toBeNull()
  })

  it('convertit une valeur NUMERIC renvoyée en texte', () => {
    expect(resolveCurrentWeight({ weight: '72.50' }, { current_weight: 80 })).toBe(72.5)
  })
})

describe('deleteWeightProgress', () => {
  it('supprimer la dernière pesée recalcule le profil depuis la précédente', async () => {
    fake.rowsOf('weight_progress').push(weighIn('old', 82, at(2026, 12, 1)), weighIn('new', 79, at(2026, 12, 10)))
    const result = await deleteWeightProgress('new')
    expect(result).toMatchObject({ deleted: true, profileSynced: true })
    expect(profileWeight()).toBe(82)
    expect(fake.rowsOf('weight_progress').map((w) => w.id)).toEqual(['old']) // historique intact
  })

  it('supprimer la seule pesée conserve le poids existant du profil', async () => {
    fake.rowsOf('weight_progress').push(weighIn('only', 79, at(2026, 12, 10)))
    const result = await deleteWeightProgress('only')
    expect(result).toMatchObject({ deleted: true, profileSynced: true })
    expect(profileWeight()).toBe(80)
    expect(fake.calls.some((c) => c.table === 'user_profiles' && c.op === 'update')).toBe(false)
  })

  it("ne supprime jamais la pesée d'un autre utilisateur", async () => {
    fake.rowsOf('weight_progress').push(weighIn('theirs', 90, at(2026, 12, 10), 'user-2'))
    const result = await deleteWeightProgress('theirs')
    expect(result.deleted).toBe(false)
    expect(fake.rowsOf('weight_progress')).toHaveLength(1)
    expect(profileWeight()).toBe(80)
  })

  it('signale un échec de synchronisation après suppression', async () => {
    fake.rowsOf('weight_progress').push(weighIn('old', 82, at(2026, 12, 1)), weighIn('new', 79, at(2026, 12, 10)))
    fake.failNext('user_profiles', 'update')
    const result = await deleteWeightProgress('new')
    expect(result).toMatchObject({ deleted: true, profileSynced: false })
  })
})

describe('getWeightProgress', () => {
  it('commence au début du jour local, pas à l’heure de la requête', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 15, 18, 0)) // 15 déc. 18:00 heure locale
    fake.rowsOf('weight_progress').push(
      weighIn('before', 80, at(2026, 12, 7, 23, 59)),
      weighIn('edge-morning', 79.5, at(2026, 12, 8, 7, 0)), // < 18:00 : exclue avec l'ancien calcul
      weighIn('today', 79, at(2026, 12, 15, 7, 0))
    )
    const rows = await getWeightProgress(7)
    expect(rows.map((r) => r.id)).toEqual(['edge-morning', 'today'])
  })

  it("trie par date croissante et n'inclut que l'utilisateur connecté", async () => {
    fake.rowsOf('weight_progress').push(
      weighIn('b', 79, new Date(Date.now() - 3600e3).toISOString()),
      weighIn('a', 80, new Date(Date.now() - 2 * 86400e3).toISOString()),
      weighIn('z', 99, new Date().toISOString(), 'user-2')
    )
    expect((await getWeightProgress(30)).map((r) => r.id)).toEqual(['a', 'b'])
  })
})

describe('saveProfileEdits', () => {
  const edits = (over = {}) => ({ height: 180, target_weight: 75, fitness_goal: 'recomp', current_weight: 80, ...over })

  it("ne crée pas de pesée si le poids affiché n'a pas changé (simple réenregistrement)", async () => {
    const result = await saveProfileEdits(edits({ current_weight: '80' }), 80)
    expect(result).toMatchObject({ profileSaved: true, weightRecorded: false })
    expect(fake.rowsOf('weight_progress')).toHaveLength(0)
  })

  it('compare au poids affiché (dernière pesée), pas à la copie du profil', async () => {
    fake.rowsOf('weight_progress').push(weighIn('w', 78, at(2026, 12, 10)))
    const result = await saveProfileEdits(edits({ current_weight: 78 }), 78)
    expect(result.weightRecorded).toBe(false)
    expect(fake.rowsOf('weight_progress')).toHaveLength(1)
  })

  it('un poids modifié crée une nouvelle pesée et met le profil à jour, sans toucher aux anciennes', async () => {
    fake.rowsOf('weight_progress').push(weighIn('w', 78, at(2026, 12, 10)))
    const result = await saveProfileEdits(edits({ current_weight: '76.5' }), 78)
    expect(result).toMatchObject({ profileSaved: true, weightRecorded: true })
    expect(result.weightEntry.weight).toBe(76.5)
    expect(fake.rowsOf('weight_progress').map((w) => w.weight)).toEqual([78, 76.5])
    expect(profileWeight()).toBe(76.5)
    expect(fake.rowsOf('user_profiles')[0].fitness_goal).toBe('recomp')
  })

  it("poids invalide : rien n'est écrit et l'erreur est renvoyée", async () => {
    const result = await saveProfileEdits(edits({ current_weight: '12' }), 80)
    expect(result.validationError).toMatch(/30 et 300 kg/)
    expect(fake.rowsOf('weight_progress')).toHaveLength(0)
    expect(fake.calls.some((c) => c.table === 'user_profiles' && c.op === 'update')).toBe(false)
  })

  it("pesée refusée : le profil n'est pas modifié", async () => {
    fake.failNext('weight_progress', 'insert')
    await expect(saveProfileEdits(edits({ current_weight: 70 }), 80)).rejects.toBeTruthy()
    expect(fake.calls.some((c) => c.table === 'user_profiles' && c.op === 'update')).toBe(false)
  })

  it('pesée enregistrée mais profil refusé : échec partiel signalé, pesée conservée', async () => {
    // 1re mise à jour du profil = synchronisation (réussit), 2e = sauvegarde de la fiche (échoue)
    const original = fake.client.from
    let profileUpdateCount = 0
    fake.client.from = (table) => {
      const q = original(table)
      if (table !== 'user_profiles') return q
      const update = q.update
      q.update = (p) => {
        if (++profileUpdateCount === 2) fake.failNext('user_profiles', 'update', { message: 'profil refusé' })
        return update(p)
      }
      return q
    }
    try {
      const result = await saveProfileEdits(edits({ current_weight: 70 }), 80)
      expect(result).toMatchObject({ profileSaved: false, weightRecorded: true })
      expect(result.weightEntry.weight).toBe(70)
      expect(fake.rowsOf('weight_progress')).toHaveLength(1)
      expect(profileWeight()).toBe(70) // la synchronisation, elle, a réussi
    } finally {
      fake.client.from = original
    }
  })

  it("ancien objectif get_fit : refusé avant toute écriture, jamais converti", async () => {
    fake.rowsOf('user_profiles')[0].fitness_goal = 'get_fit'
    const result = await saveProfileEdits(edits({ fitness_goal: 'get_fit', current_weight: 70 }), 80)
    expect(result).toMatchObject({ profileSaved: false, weightRecorded: false })
    expect(result.validationError).toMatch(/Remise en forme.*n'est plus accepté/)
    expect(fake.rowsOf('weight_progress')).toHaveLength(0) // pas d'échec partiel
    expect(fake.calls.some((c) => c.table === 'user_profiles' && c.op === 'update')).toBe(false)
    expect(fake.rowsOf('user_profiles')[0].fitness_goal).toBe('get_fit')
  })

  it("ancien objectif remplacé par l'utilisateur : la sauvegarde passe", async () => {
    fake.rowsOf('user_profiles')[0].fitness_goal = 'get_fit'
    const result = await saveProfileEdits(edits({ fitness_goal: 'maintain' }), 80)
    expect(result.profileSaved).toBe(true)
    expect(fake.rowsOf('user_profiles')[0].fitness_goal).toBe('maintain')
  })

  it("objectif vide (« Sélectionner... ») : non envoyé, l'objectif existant est conservé", async () => {
    fake.rowsOf('user_profiles')[0].fitness_goal = 'recomp'
    const result = await saveProfileEdits(edits({ fitness_goal: '', height: 181 }), 80)
    expect(result.profileSaved).toBe(true)
    const update = fake.calls.find((c) => c.table === 'user_profiles' && c.op === 'update')
    expect(update.payload).not.toHaveProperty('fitness_goal')
    expect(fake.rowsOf('user_profiles')[0]).toMatchObject({ fitness_goal: 'recomp', height: 181 })
  })

  it('champ poids vidé : aucune pesée, poids du profil inchangé', async () => {
    const result = await saveProfileEdits(edits({ current_weight: '' }), 80)
    expect(result.weightRecorded).toBe(false)
    expect(profileWeight()).toBe(80)
  })
})
