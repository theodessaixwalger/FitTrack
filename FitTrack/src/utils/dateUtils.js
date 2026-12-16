// Dates calendaires "YYYY-MM-DD" (clés de jour), distinctes des timestamps.
// Les timestamps (recorded_at, updated_at…) restent en toISOString().

const pad = (n) => String(n).padStart(2, '0')

// Jour calendaire dans le fuseau de l'appareil (pas UTC).
export const getLocalDateKey = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

// Les calculs se font en UTC pur sur la clé : aucun changement d'heure n'existe en UTC.
const dateKeyToUTC = (dateKey) => {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export const addDaysToDateKey = (dateKey, amount) => {
  const date = dateKeyToUTC(dateKey)
  date.setUTCDate(date.getUTCDate() + amount)
  return date.toISOString().slice(0, 10)
}

// Convention de Date#getDay : 0 = dimanche, 1 = lundi, …, 6 = samedi.
export const getDayIndexFromDateKey = (dateKey) => dateKeyToUTC(dateKey).getUTCDay()

// Minuit local du jour donné (Date), pour borner une requête sur un horodatage
export const startOfLocalDay = (dateKey) => {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d)
}
