import { describe, expect, it } from 'vitest'
import { mapOffProduct } from '../../api/_lib/openFoodFacts.js'
import {
  convertQuantity,
  formatQuantity,
  getFoodReference,
  getQuantityStep,
  getQuickQuantities,
  MAX_QUANTITY,
  NutritionError,
  parseQuantity,
  scaleFoodNutrition,
  sumNutrition
} from './nutritionMath.js'

// 20 g de protéines pour 100 g
const chicken = { name: 'Poulet', serving_size: 100, serving_unit: 'g', calories: 120, proteins: 20, carbs: 0, fats: 4 }
const milk = { name: 'Lait', serving_size: 100, serving_unit: 'ml', calories: 46, proteins: 3.2, carbs: 4.8, fats: 1.5 }
const egg = { name: 'Œuf', serving_size: 1, serving_unit: 'unit', calories: 78, proteins: 6.3, carbs: 0.6, fats: 5.3 }
const bar = { name: 'Barre', serving_size: 35, serving_unit: 'g', calories: 140, proteins: 10, carbs: 15, fats: 4.2 }

describe('calculs de base', () => {
  it.each([
    [50, { calories: 60, proteins: 10, carbs: 0, fats: 2 }],
    [100, { calories: 120, proteins: 20, carbs: 0, fats: 4 }],
    [150, { calories: 180, proteins: 30, carbs: 0, fats: 6 }]
  ])('%s g sur une référence de 100 g', (qty, expected) => {
    expect(scaleFoodNutrition(chicken, qty)).toEqual(expected)
  })

  it('une référence autre que 100 g (barre de 35 g)', () => {
    const n = scaleFoodNutrition(bar, 70)
    expect(n.calories).toBeCloseTo(280, 10)
    expect(n.proteins).toBeCloseTo(20, 10)
  })

  it('une quantité décimale, sans arrondi', () => {
    const n = scaleFoodNutrition(chicken, 33.3)
    expect(n.proteins).toBeCloseTo(6.66, 10)
    expect(n.calories).toBeCloseTo(39.96, 10)
  })

  it('une portion entière et une demi-portion (aliment à la pièce)', () => {
    expect(scaleFoodNutrition(egg, 1)).toEqual({ calories: 78, proteins: 6.3, carbs: 0.6, fats: 5.3 })
    expect(scaleFoodNutrition(egg, 0.5).calories).toBe(39)
  })

  it.each([0, -10, 'abc', '', null, undefined, NaN, Infinity, -Infinity, MAX_QUANTITY + 1])(
    'refuse la quantité %s',
    (qty) => {
      expect(parseQuantity(qty)).toBeNull()
      expect(scaleFoodNutrition(chicken, qty)).toBeNull()
    }
  )

  it('accepte les décimales avec virgule ou point', () => {
    expect(parseQuantity('12,5')).toBe(12.5)
    expect(parseQuantity(' 0.25 ')).toBe(0.25)
    expect(parseQuantity('12abc')).toBeNull() // pas de lecture partielle façon parseFloat
  })
})

describe('unités', () => {
  it('grammes vers grammes, millilitres vers millilitres, pièces vers pièces', () => {
    expect(scaleFoodNutrition(chicken, 200, 'g').proteins).toBe(40)
    expect(scaleFoodNutrition(milk, 250, 'ml').calories).toBeCloseTo(115, 10)
    expect(scaleFoodNutrition(egg, 3, 'unit').calories).toBe(234)
  })

  it('une portion personnelle devient une quantité dans l’unité de référence', () => {
    const oatsPortion = { name: 'Bol', quantity: 40 } // food_portions.quantity, en g pour ces flocons
    const oats = { serving_size: 100, serving_unit: 'g', calories: 370, proteins: 13, carbs: 60, fats: 7 }
    const count = 1.5
    const n = scaleFoodNutrition(oats, oatsPortion.quantity * count)
    expect(n.calories).toBeCloseTo(222, 10) // 60 g et non 40 g × 1,5 × 100
  })

  it('refuse une conversion g ↔ ml sans densité connue', () => {
    expect(() => scaleFoodNutrition(milk, 250, 'g')).toThrow(NutritionError)
    expect(() => scaleFoodNutrition(chicken, 100, 'ml')).toThrow(/sans équivalence connue/)
  })

  it('refuse de comparer des pièces et des grammes', () => {
    expect(() => convertQuantity(2, 'unit', 'g')).toThrowError(expect.objectContaining({ code: 'INCOMPATIBLE_UNITS' }))
    expect(() => scaleFoodNutrition(egg, 50, 'g')).toThrow(NutritionError)
  })

  it('propose des quantités rapides adaptées à l’unité', () => {
    expect(getQuickQuantities('g', 100)).toEqual([25, 50, 100, 150, 200])
    expect(getQuickQuantities('ml', 100)).toEqual([100, 200, 250, 330, 500])
    expect(getQuickQuantities('unit', 1)).toEqual([0.5, 1, 2, 3])
    expect(getQuickQuantities('portion', 30)).toEqual([15, 30, 60])
    expect(getQuantityStep('unit')).toBe(0.5)
    expect(getQuantityStep('g')).toBe(5)
  })

  it('affiche quantité et unité de manière explicite', () => {
    expect(formatQuantity(150, 'g')).toBe('150 g')
    expect(formatQuantity(0.1 + 0.2, 'ml')).toBe('0,3 ml')
    expect(formatQuantity(1, 'unit')).toBe('1 unité')
    expect(formatQuantity(1.5, 'unit')).toBe('1,5 unités')
  })
})

describe('aliments et code-barres', () => {
  const offProduct = (extra = {}, nutriments = {}) => ({
    product_name: 'Produit',
    brands: 'Marque',
    nutriments: { 'energy-kcal_100g': 250, proteins_100g: 8, carbohydrates_100g: 30, fat_100g: 10, ...nutriments },
    ...extra
  })

  it('aliment Open Food Facts par 100 g : valeurs de référence conservées', () => {
    const { food } = mapOffProduct(offProduct({ product_quantity_unit: 'g', serving_quantity: 30 }), '3000000000001')
    expect(food).toMatchObject({ serving_size: 100, serving_unit: 'g', calories: 250, proteins: 8, serving_quantity: 30 })
    expect(scaleFoodNutrition(food, food.serving_quantity)).toEqual({ calories: 75, proteins: 2.4, carbs: 9, fats: 3 })
  })

  it('aliment Open Food Facts par 100 ml (boisson)', () => {
    const { food } = mapOffProduct(offProduct({ product_quantity_unit: 'ml', serving_quantity: 330, serving_quantity_unit: 'ml' }, { 'energy-kcal_100g': 42, proteins_100g: 0, carbohydrates_100g: 10.6, fat_100g: 0 }), '5449000000996')
    expect(food).toMatchObject({ serving_size: 100, serving_unit: 'ml', serving_quantity: 330 })
    expect(scaleFoodNutrition(food, 330, 'ml').calories).toBeCloseTo(138.6, 10)
    expect(() => scaleFoodNutrition(food, 330, 'g')).toThrow(NutritionError)
  })

  it("ignore une portion d'emballage dans une autre unité que la référence", () => {
    const { food } = mapOffProduct(offProduct({ product_quantity_unit: 'g', serving_quantity: 250, serving_quantity_unit: 'ml' }), '3000000000002')
    expect(food.serving_unit).toBe('g')
    expect(food.serving_quantity).toBeNull()
  })

  it('aliment Open Food Facts incomplet : aucune valeur inventée', () => {
    const result = mapOffProduct(offProduct({}, { fat_100g: undefined }), '3000000000003')
    expect(result.complete).toBe(false)
    expect(result.partial.fats).toBeNull()
    // Une fiche à laquelle il manque une macro n'est jamais calculée comme si elle valait 0
    expect(scaleFoodNutrition({ ...chicken, fats: null }, 100)).toBeNull()
    expect(getFoodReference({ ...chicken, serving_size: 0 })).toBeNull()
  })

  it('aliment manuel : calories de référence conservées, pas recalculées en 4/4/9', () => {
    const manual = { serving_size: 100, serving_unit: 'g', calories: 400, proteins: 10, carbs: 50, fats: 10 } // 4/4/9 donnerait 330
    expect(scaleFoodNutrition(manual, 50).calories).toBe(200)
  })

  it("la quantité n'est appliquée qu'une fois : la fiche de l'aliment n'est pas modifiée", () => {
    const food = { ...chicken }
    scaleFoodNutrition(food, 250)
    expect(food).toEqual(chicken)
    expect(scaleFoodNutrition(food, 250).proteins).toBe(50)
  })
})

describe('sommes', () => {
  it('additionne sans arrondi et signale les éléments inconnus', () => {
    const total = sumNutrition([
      scaleFoodNutrition(chicken, 33.3),
      scaleFoodNutrition(chicken, 33.3),
      scaleFoodNutrition(chicken, 33.4),
      null
    ])
    expect(total.proteins).toBeCloseTo(20, 10)
    expect(total.unknownItems).toBe(1)
  })
})
