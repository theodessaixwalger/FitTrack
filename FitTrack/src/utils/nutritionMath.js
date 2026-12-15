// Calculs nutritionnels : une seule règle pour les aliments, recettes, repas et journées.
//
// Modèle (table `foods`) : `calories`, `proteins`, `carbs`, `fats` sont donnés pour
// `serving_size` `serving_unit` (ex. 100 g, 100 ml, 1 unité). Une quantité consommée
// (meal_foods.quantity, recipe_ingredients.quantity, food_portions.quantity) est
// toujours exprimée dans le `serving_unit` de son aliment.
//
//   valeur consommée = valeur de référence × quantité consommée / quantité de référence
//
// Aucun arrondi ici : on arrondit uniquement à l'affichage.

export const NUTRIENT_KEYS = ['calories', 'proteins', 'carbs', 'fats']
export const EMPTY_NUTRITION = Object.freeze({ calories: 0, proteins: 0, carbs: 0, fats: 0, unknownItems: 0 })

// Garde-fou contre les fautes de frappe (100 kg, 100 l ou 100 000 unités)
export const MAX_QUANTITY = 100000

export class NutritionError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

// Nombre fini ou null ; accepte "12,5". Une chaîne vide n'est pas 0.
export function toFiniteNumber(value) {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    const trimmed = value.trim().replace(',', '.')
    if (trimmed === '') return null
    value = Number(trimmed)
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

// Quantité consommée valide (> 0, finie, raisonnable) ou null
export function parseQuantity(value) {
  const n = toFiniteNumber(value)
  return n !== null && n > 0 && n <= MAX_QUANTITY ? n : null
}

// Supprime le bruit des flottants (0.1 × 3 = 0.30000000000000004) sans arrondir réellement
export const cleanNumber = (n) => Number(n.toPrecision(12))

const UNIT_LABELS = { g: 'g', ml: 'ml' }

// "150 g", "250 ml", "1 unité", "2,5 unités"
export function formatQuantity(quantity, unit) {
  const q = String(cleanNumber(Number(quantity))).replace('.', ',')
  if (unit === 'unit') return `${q} unité${Number(quantity) > 1 ? 's' : ''}`
  return `${q} ${UNIT_LABELS[unit] ?? unit ?? ''}`.trim()
}

// Référence nutritionnelle exploitable, ou null si une donnée manque (jamais de valeur inventée)
export function getFoodReference(food) {
  if (!food) return null
  const size = toFiniteNumber(food.serving_size)
  if (!(size > 0)) return null
  const values = {}
  for (const key of NUTRIENT_KEYS) {
    const v = toFiniteNumber(food[key])
    if (v === null || v < 0) return null
    values[key] = v
  }
  return { size, unit: food.serving_unit ?? null, values }
}

// Aucune conversion masse ↔ volume ↔ pièce : FitTrack ne connaît ni densité ni poids unitaire
export function convertQuantity(quantity, fromUnit, toUnit) {
  if (fromUnit === toUnit) return quantity
  throw new NutritionError(
    'INCOMPATIBLE_UNITS',
    `Impossible de convertir des ${UNIT_LABELS[fromUnit] ?? fromUnit} en ${UNIT_LABELS[toUnit] ?? toUnit} sans équivalence connue pour cet aliment.`
  )
}

// Valeurs consommées pour `quantity` (dans `unit`, par défaut l'unité de l'aliment).
// null si l'aliment ou la quantité sont inexploitables ; erreur si les unités sont incompatibles.
export function scaleFoodNutrition(food, quantity, unit = food?.serving_unit) {
  const ref = getFoodReference(food)
  const qty = parseQuantity(quantity)
  if (!ref || qty === null) return null
  const inRefUnit = convertQuantity(qty, unit ?? null, ref.unit)
  const out = {}
  for (const key of NUTRIENT_KEYS) out[key] = (ref.values[key] * inRefUnit) / ref.size
  return out
}

// Somme de valeurs nutritionnelles ; un élément null est compté comme inconnu, pas comme 0
export function sumNutrition(items) {
  const total = { ...EMPTY_NUTRITION }
  for (const item of items) {
    if (!item) {
      total.unknownItems += 1
      continue
    }
    for (const key of NUTRIENT_KEYS) total[key] += item[key]
    total.unknownItems += item.unknownItems ?? 0
  }
  return total
}

// Quantités rapides et pas du stepper, selon l'unité de l'aliment
export function getQuickQuantities(unit, servingSize) {
  if (unit === 'g') return [25, 50, 100, 150, 200]
  if (unit === 'ml') return [100, 200, 250, 330, 500]
  if (unit === 'unit') return [0.5, 1, 2, 3]
  // Unité inconnue : multiples de la référence de l'aliment
  const size = parseQuantity(servingSize)
  return size ? [0.5, 1, 2].map((m) => cleanNumber(size * m)) : []
}

export const getQuantityStep = (unit) => (unit === 'unit' ? 0.5 : unit === 'g' || unit === 'ml' ? 5 : 1)
