import { supabase } from '../config/supabase'
import { getLocalDateKey, addDaysToDateKey, getDayIndexFromDateKey } from '../utils/dateUtils'

const DAY_NAMES = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']

const isActiveRow = (row) => Boolean(row.has_workout || row.has_logged_nutrition)

// Logger l'activité du jour
export const logActivity = async (userId, hasWorkout = false, hasLoggedNutrition = false) => {
  try {
    // L'upsert PostgREST ne met à jour que les colonnes envoyées : on n'envoie que
    // les indicateurs vrais, pour ne jamais repasser un indicateur déjà vrai à false.
    const row = { user_id: userId, activity_date: getLocalDateKey() }
    if (hasWorkout) row.has_workout = true
    if (hasLoggedNutrition) row.has_logged_nutrition = true

    const { data, error } = await supabase
      .from('user_activity')
      .upsert(row, { onConflict: 'user_id,activity_date' })
      .select()
      .single()

    if (error) throw error
    return data
  } catch (error) {
    console.error('Error logging activity:', error)
    throw error
  }
}

// Calculer le streak actuel
export const getCurrentStreak = async (userId) => {
  try {
    const { data, error } = await supabase
      .from('user_activity')
      .select('activity_date, has_workout, has_logged_nutrition')
      .eq('user_id', userId)
      .order('activity_date', { ascending: false })
      .limit(365) // Limiter à 1 an

    if (error) throw error

    if (!data || data.length === 0) {
      return { streak: 0, lastActivityDate: null }
    }

    const activeDays = new Set(data.filter(isActiveRow).map((row) => row.activity_date))
    const todayKey = getLocalDateKey()

    // Aujourd'hui pas encore validé : la série court jusqu'à hier et reste
    // sauvable jusqu'à minuit (c'est ce que dit l'alerte push)
    let day = activeDays.has(todayKey) ? todayKey : addDaysToDateKey(todayKey, -1)
    let streak = 0
    while (activeDays.has(day)) {
      streak++
      day = addDaysToDateKey(day, -1)
    }

    return {
      streak,
      lastActivityDate: data[0].activity_date
    }
  } catch (error) {
    console.error('Error getting streak:', error)
    throw error
  }
}

// Récupérer les 7 derniers jours (du plus ancien à aujourd'hui)
export const getLast7Days = async (userId) => {
  try {
    const todayKey = getLocalDateKey()

    const { data, error } = await supabase
      .from('user_activity')
      .select('activity_date, has_workout, has_logged_nutrition')
      .eq('user_id', userId)
      .gte('activity_date', addDaysToDateKey(todayKey, -6))
      .lte('activity_date', todayKey)
      .order('activity_date', { ascending: true })

    if (error) throw error

    const days = []
    for (let i = 6; i >= 0; i--) {
      const dateStr = addDaysToDateKey(todayKey, -i)
      const activity = data?.find(d => d.activity_date === dateStr)

      days.push({
        date: dateStr,
        dayName: DAY_NAMES[getDayIndexFromDateKey(dateStr)],
        isActive: activity ? isActiveRow(activity) : false,
        isToday: i === 0
      })
    }

    return days
  } catch (error) {
    console.error('Error getting last 7 days:', error)
    throw error
  }
}
