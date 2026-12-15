import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

process.env.TZ = 'Europe/Paris'

// Table user_activity en mémoire, avec la sémantique de l'upsert PostgREST :
// en cas de conflit, seules les colonnes envoyées sont mises à jour.
const db = vi.hoisted(() => ({ rows: [], upserts: [], failWith: null }))

vi.mock('../config/supabase', () => {
  const query = () => {
    const filters = []
    let ascending = true
    let limit = Infinity
    let upserted = null
    const q = {
      select: () => q,
      eq: (col, val) => (filters.push((r) => r[col] === val), q),
      gte: (col, val) => (filters.push((r) => r[col] >= val), q),
      lte: (col, val) => (filters.push((r) => r[col] <= val), q),
      order: (_col, opts) => ((ascending = opts.ascending), q),
      limit: (n) => ((limit = n), q),
      upsert: (row) => {
        db.upserts.push(row)
        if (db.failWith) return q
        const existing = db.rows.find((r) => r.user_id === row.user_id && r.activity_date === row.activity_date)
        if (existing) Object.assign(existing, row)
        else db.rows.push({ has_workout: false, has_logged_nutrition: false, ...row })
        upserted = db.rows.find((r) => r.user_id === row.user_id && r.activity_date === row.activity_date)
        return q
      },
      single: () => q,
      then: (resolve) => {
        if (db.failWith) return resolve({ data: null, error: db.failWith })
        if (upserted) return resolve({ data: { ...upserted }, error: null })
        const data = db.rows
          .filter((r) => filters.every((f) => f(r)))
          .sort((a, b) => (ascending ? 1 : -1) * a.activity_date.localeCompare(b.activity_date))
          .slice(0, limit)
          .map((r) => ({ ...r }))
        return resolve({ data, error: null })
      },
    }
    return q
  }
  return { supabase: { from: () => query() } }
})

const { logActivity, getCurrentStreak, getLast7Days } = await import('./streakService.js')

const USER = 'user-1'
const active = (activity_date, has_workout = true, has_logged_nutrition = false) =>
  ({ user_id: USER, activity_date, has_workout, has_logged_nutrition })
const setNow = (iso) => vi.setSystemTime(new Date(iso))

beforeEach(() => {
  db.rows = []
  db.upserts = []
  db.failWith = null
  vi.useFakeTimers()
  setNow('2026-12-15T10:00:00Z') // mardi 15 décembre, 11:00 à Paris
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('getCurrentStreak', () => {
  it('vaut 0 sans historique', async () => {
    expect(await getCurrentStreak(USER)).toEqual({ streak: 0, lastActivityDate: null })
  })

  it("compte aujourd'hui s'il est actif", async () => {
    db.rows = [active('2026-12-15')]
    expect((await getCurrentStreak(USER)).streak).toBe(1)
  })

  it("conserve la série jusqu'à minuit si seul hier est actif", async () => {
    db.rows = [active('2026-12-14'), active('2026-12-13', false, true)]
    expect(await getCurrentStreak(USER)).toEqual({ streak: 2, lastActivityDate: '2026-12-14' })
  })

  it('compte deux jours consécutifs, aujourd’hui inclus', async () => {
    db.rows = [active('2026-12-15', false, true), active('2026-12-14')]
    expect((await getCurrentStreak(USER)).streak).toBe(2)
  })

  it('est interrompue par un jour manquant', async () => {
    db.rows = [active('2026-12-15'), active('2026-12-14'), active('2026-12-12'), active('2026-12-11')]
    expect((await getCurrentStreak(USER)).streak).toBe(2)
  })

  it("vaut 0 si ni aujourd'hui ni hier ne sont actifs", async () => {
    db.rows = [active('2026-12-13')]
    expect((await getCurrentStreak(USER)).streak).toBe(0)
  })

  it('ignore une ligne sans aucune activité', async () => {
    db.rows = [active('2026-12-15', false, false), active('2026-12-14')]
    expect((await getCurrentStreak(USER)).streak).toBe(1)
  })

  it("utilise le jour local après minuit (UTC encore la veille)", async () => {
    setNow('2026-12-15T23:30:00Z') // 00:30 le 16 à Paris
    db.rows = [active('2026-12-16'), active('2026-12-15')]
    expect((await getCurrentStreak(USER)).streak).toBe(2)
  })

  it("traverse le passage à l'heure d'été", async () => {
    setNow('2026-03-30T08:00:00Z')
    db.rows = ['2026-03-30', '2026-03-29', '2026-03-28', '2026-03-27'].map((d) => active(d))
    expect((await getCurrentStreak(USER)).streak).toBe(4)
  })

  it("traverse le passage à l'heure d'hiver", async () => {
    setNow('2026-10-26T08:00:00Z')
    db.rows = ['2026-10-26', '2026-10-25', '2026-10-24'].map((d) => active(d))
    expect((await getCurrentStreak(USER)).streak).toBe(3)
  })

  it('remonte une erreur Supabase au lieu de renvoyer 0', async () => {
    db.failWith = { message: 'boom' }
    await expect(getCurrentStreak(USER)).rejects.toEqual({ message: 'boom' })
  })
})

describe('logActivity', () => {
  const todayRow = () => db.rows.find((r) => r.activity_date === '2026-12-15')

  it('enregistre la date locale, pas la date UTC', async () => {
    setNow('2026-12-15T23:30:00Z') // 00:30 le 16 à Paris
    await logActivity(USER, true, false)
    expect(db.rows[0].activity_date).toBe('2026-12-16')
  })

  it("entraînement puis nutrition : les deux indicateurs restent vrais", async () => {
    await logActivity(USER, true, false)
    expect(todayRow()).toMatchObject({ has_workout: true, has_logged_nutrition: false })
    await logActivity(USER, false, true)
    expect(todayRow()).toMatchObject({ has_workout: true, has_logged_nutrition: true })
    await logActivity(USER, true, false)
    expect(todayRow()).toMatchObject({ has_workout: true, has_logged_nutrition: true })
    expect(db.rows).toHaveLength(1)
  })

  it("nutrition puis entraînement : les deux indicateurs restent vrais", async () => {
    await logActivity(USER, false, true)
    await logActivity(USER, true, false)
    expect(todayRow()).toMatchObject({ has_workout: true, has_logged_nutrition: true })
  })

  it("plusieurs activités nutrition ne retirent pas l'entraînement", async () => {
    db.rows = [active('2026-12-15', true, false)]
    await logActivity(USER, false, true)
    await logActivity(USER, false, true)
    expect(todayRow()).toMatchObject({ has_workout: true, has_logged_nutrition: true })
  })

  it("n'envoie jamais d'indicateur à false", async () => {
    await logActivity(USER, true, false)
    await logActivity(USER, false, true)
    for (const row of db.upserts) expect(Object.values(row)).not.toContain(false)
  })

  it('remonte une erreur Supabase', async () => {
    db.failWith = { message: 'write failed' }
    await expect(logActivity(USER, true)).rejects.toEqual({ message: 'write failed' })
  })
})

describe('getLast7Days', () => {
  it('renvoie les 7 derniers jours dans l’ordre, avec les bons noms', async () => {
    db.rows = [active('2026-12-15', false, true), active('2026-12-12'), active('2026-12-08')]
    const days = await getLast7Days(USER)
    expect(days.map((d) => d.date)).toEqual([
      '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15',
    ])
    expect(days.map((d) => d.dayName)).toEqual(['Mer', 'Jeu', 'Ven', 'Sam', 'Dim', 'Lun', 'Mar'])
    expect(days.map((d) => d.isActive)).toEqual([false, false, false, true, false, false, true])
    expect(days.map((d) => d.isToday)).toEqual([false, false, false, false, false, false, true])
  })

  it("utilise le jour local après minuit et à travers le changement d'heure", async () => {
    setNow('2026-10-26T23:30:00Z') // 00:30 le mardi 27 à Paris, après le passage à l'heure d'hiver
    const days = await getLast7Days(USER)
    expect(days[0]).toMatchObject({ date: '2026-10-21', dayName: 'Mer' })
    expect(days[4]).toMatchObject({ date: '2026-10-25', dayName: 'Dim' })
    expect(days[6]).toMatchObject({ date: '2026-10-27', dayName: 'Mar', isToday: true })
  })
})
