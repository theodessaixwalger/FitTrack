import { beforeEach, describe, expect, it } from 'vitest'
import { vi } from 'vitest'
import { __fake as fake } from '../config/supabase'
import {
  addFoodToMeal,
  addRecipeEntryToMeal,
  calculateDailyNutrition,
  calculateMealNutrition,
  createMeal,
  removeFoodFromMeal,
  updateMealFoodQuantity
} from './mealService.js'
import { addIngredientToRecipe, addRecipeToMeal, calculateRecipeNutrition, calculateRecipeTotals } from './recipeService.js'
import { NutritionError } from '../utils/nutritionMath.js'

vi.mock('../config/supabase', async () => {
  const { createFakeSupabase } = await import('../test/fakeSupabase.js')
  const fake = createFakeSupabase()
  return { supabase: fake.client, __fake: fake }
})

const USER = 'user-1'
const DATE = '2026-12-15'

const FOODS = {
  rice: { id: 'rice', name: 'Riz cuit', serving_size: 100, serving_unit: 'g', calories: 130, proteins: 2.7, carbs: 28, fats: 0.3 },
  chicken: { id: 'chicken', name: 'Poulet', serving_size: 100, serving_unit: 'g', calories: 120, proteins: 20, carbs: 0, fats: 4 },
  egg: { id: 'egg', name: 'Œuf', serving_size: 1, serving_unit: 'unit', calories: 78, proteins: 6.3, carbs: 0.6, fats: 5.3 },
  oil: { id: 'oil', name: 'Huile', serving_size: 100, serving_unit: 'ml', calories: 828, proteins: 0, carbs: 0, fats: 92 }
}

// Recharge les repas depuis les tables, comme getMealsByDate (meal_foods → foods, meal_recipes → recipes → ingrédients)
function reloadMeals() {
  const foodsById = Object.fromEntries(fake.rowsOf('foods').map((f) => [f.id, f]))
  const recipeWithIngredients = (id) => {
    const recipe = fake.rowsOf('recipes').find((r) => r.id === id)
    return recipe && {
      ...recipe,
      recipe_ingredients: fake.rowsOf('recipe_ingredients')
        .filter((i) => i.recipe_id === id)
        .map((i) => ({ ...i, foods: foodsById[i.food_id] }))
    }
  }
  return JSON.parse(JSON.stringify(fake.rowsOf('meals').filter((m) => m.date === DATE).map((meal) => ({
    ...meal,
    meal_foods: fake.rowsOf('meal_foods').filter((mf) => mf.meal_id === meal.id).map((mf) => ({ ...mf, foods: foodsById[mf.food_id] })),
    meal_recipes: fake.rowsOf('meal_recipes').filter((mr) => mr.meal_id === meal.id).map((mr) => ({ ...mr, recipes: recipeWithIngredients(mr.recipe_id) }))
  }))))
}

async function createRecipe(name, servings, ingredients) {
  const recipe = { id: `recipe-${name}`, user_id: USER, name, servings }
  fake.rowsOf('recipes').push(recipe)
  for (const [foodId, qty] of ingredients) await addIngredientToRecipe(recipe.id, foodId, qty)
  return reloadRecipe(recipe.id)
}
const reloadRecipe = (id) => {
  const recipe = fake.rowsOf('recipes').find((r) => r.id === id)
  return {
    ...recipe,
    recipe_ingredients: fake.rowsOf('recipe_ingredients').filter((i) => i.recipe_id === id).map((i) => ({ ...i, foods: FOODS[i.food_id] }))
  }
}

beforeEach(() => {
  fake.reset()
  fake.rowsOf('foods').push(...Object.values(FOODS).map((f) => ({ ...f })))
})

describe('repas et journée', () => {
  it('ajouter un aliment enregistre la quantité saisie, pas la référence', async () => {
    const meal = await createMeal(USER, 'lunch', DATE)
    await addFoodToMeal(meal.id, 'chicken', 150)
    expect(fake.rowsOf('meal_foods')).toEqual([expect.objectContaining({ meal_id: meal.id, food_id: 'chicken', quantity: 150 })])
    const [reloaded] = reloadMeals()
    expect(calculateMealNutrition(reloaded)).toEqual({ calories: 180, proteins: 30, carbs: 0, fats: 6, unknownItems: 0 })
  })

  it('refuse une quantité invalide sans rien écrire', async () => {
    const meal = await createMeal(USER, 'lunch', DATE)
    for (const bad of [0, -5, 'abc', '', null, Infinity]) {
      await expect(addFoodToMeal(meal.id, 'chicken', bad)).rejects.toBeInstanceOf(NutritionError)
    }
    expect(fake.rowsOf('meal_foods')).toEqual([])
  })

  it('modifier une quantité met à jour les macros', async () => {
    const meal = await createMeal(USER, 'lunch', DATE)
    const row = await addFoodToMeal(meal.id, 'rice', 200)
    await updateMealFoodQuantity(row.id, 150)
    expect(calculateDailyNutrition(reloadMeals()).carbs).toBeCloseTo(42, 10)
    await expect(updateMealFoodQuantity(row.id, 0)).rejects.toBeInstanceOf(NutritionError)
    expect(fake.rowsOf('meal_foods')[0].quantity).toBe(150)
  })

  it('supprimer un aliment le retire des totaux', async () => {
    const meal = await createMeal(USER, 'lunch', DATE)
    const rice = await addFoodToMeal(meal.id, 'rice', 100)
    await addFoodToMeal(meal.id, 'chicken', 100)
    await removeFoodFromMeal(rice.id)
    expect(calculateDailyNutrition(reloadMeals())).toMatchObject({ calories: 120, proteins: 20 })
  })

  it('le même aliment ajouté plusieurs fois et plusieurs aliments s’additionnent', async () => {
    const meal = await createMeal(USER, 'dinner', DATE)
    await addFoodToMeal(meal.id, 'egg', 1)
    await addFoodToMeal(meal.id, 'egg', 0.5)
    await addFoodToMeal(meal.id, 'oil', 10)
    const total = calculateDailyNutrition(reloadMeals())
    expect(total.calories).toBeCloseTo(78 * 1.5 + 82.8, 10)
    expect(total.fats).toBeCloseTo(5.3 * 1.5 + 9.2, 10)
  })

  it('la somme journalière est la somme exacte des valeurs non arrondies', async () => {
    const breakfast = await createMeal(USER, 'breakfast', DATE)
    const lunch = await createMeal(USER, 'lunch', DATE)
    // 3 × 33,3 g : arrondir chaque ligne à l'unité donnerait 3 × 7 = 21 g au lieu de 20 g
    for (const meal of [breakfast, lunch, lunch]) await addFoodToMeal(meal.id, 'chicken', 33.3)
    const total = calculateDailyNutrition(reloadMeals())
    expect(total.proteins).toBeCloseTo(19.98, 10)
    expect(total.calories).toBeCloseTo(119.88, 10)
  })

  it('les valeurs sont identiques avant et après rechargement', async () => {
    const meal = await createMeal(USER, 'lunch', DATE)
    const added = []
    for (const [foodId, qty] of [['rice', 180], ['chicken', 125.5], ['egg', 2]]) {
      const row = await addFoodToMeal(meal.id, foodId, qty)
      added.push({ ...row, foods: FOODS[foodId] })
    }
    const beforeReload = calculateMealNutrition({ meal_foods: added })
    const afterReload = calculateDailyNutrition(reloadMeals())
    expect(afterReload).toEqual(beforeReload)
  })

  it('un aliment inexploitable est signalé, jamais compté comme 0', () => {
    const total = calculateDailyNutrition([{
      meal_foods: [
        { quantity: 100, foods: FOODS.chicken },
        { quantity: 100, foods: { ...FOODS.rice, serving_size: 0 } },
        { quantity: 100, foods: null }
      ]
    }])
    expect(total).toMatchObject({ calories: 120, unknownItems: 2 })
  })
})

describe('recettes', () => {
  it('calcule les totaux, par portion, et pour un nombre de portions modifié', async () => {
    // 4 portions : 400 g de riz, 300 g de poulet, 2 œufs, 15 ml d'huile
    const recipe = await createRecipe('bowl', 4, [['rice', 400], ['chicken', 300], ['egg', 2], ['oil', 15]])
    const totals = calculateRecipeTotals(recipe)
    expect(totals.calories).toBeCloseTo(520 + 360 + 156 + 124.2, 10)
    expect(totals.unknownItems).toBe(0)

    const one = calculateRecipeNutrition(recipe, 1)
    const two = calculateRecipeNutrition(recipe, 2)
    expect(one.calories).toBeCloseTo(totals.calories / 4, 10)
    expect(two.calories).toBeCloseTo(totals.calories / 2, 10) // 2 portions sur 4 = la moitié exacte
    expect(calculateRecipeNutrition(recipe, 4).proteins).toBeCloseTo(totals.proteins, 10)
    expect(calculateRecipeNutrition(recipe, 1.5).fats).toBeCloseTo((totals.fats * 1.5) / 4, 10)
    expect(calculateRecipeNutrition(recipe, 0)).toBeNull()
  })

  it('refuse un ingrédient à quantité invalide', async () => {
    await expect(addIngredientToRecipe('r', 'rice', 0)).rejects.toBeInstanceOf(NutritionError)
    await expect(addIngredientToRecipe('r', 'rice', '')).rejects.toBeInstanceOf(NutritionError)
    expect(fake.rowsOf('recipe_ingredients')).toEqual([])
  })

  it('signale un ingrédient sans données nutritionnelles', () => {
    const recipe = { servings: 2, recipe_ingredients: [{ quantity: 100, foods: FOODS.rice }, { quantity: 50, foods: { ...FOODS.oil, fats: null } }] }
    expect(calculateRecipeNutrition(recipe, 2)).toMatchObject({ calories: 130, unknownItems: 1 })
  })

  it('ajouter une recette en entrée de repas applique le facteur de portion une seule fois', async () => {
    const recipe = await createRecipe('bowl', 4, [['rice', 400], ['chicken', 300]])
    const meal = await createMeal(USER, 'lunch', DATE)
    await addFoodToMeal(meal.id, 'egg', 1)
    await addRecipeEntryToMeal(meal.id, recipe.id, 2)
    const total = calculateDailyNutrition(reloadMeals())
    expect(total.calories).toBeCloseTo(78 + (520 + 360) / 2, 10)
    expect(fake.rowsOf('meals')).toHaveLength(1) // repas existant réutilisé
  })

  it('développer une recette dans un repas garde les quantités décimales exactes', async () => {
    const recipe = await createRecipe('omelette', 2, [['egg', 1], ['oil', 5]])
    const meal = await createMeal(USER, 'breakfast', DATE)
    await addRecipeToMeal(meal.id, recipe, 0.5) // 1/4 de la recette
    expect(fake.rowsOf('meal_foods').map((r) => [r.food_id, r.quantity])).toEqual([['egg', 0.25], ['oil', 1.25]])
    const total = calculateDailyNutrition(reloadMeals())
    expect(total.calories).toBeCloseTo(calculateRecipeNutrition(recipe, 0.5).calories, 10)
  })

  it('refuse un nombre de portions invalide sans rien écrire', async () => {
    const recipe = await createRecipe('omelette', 2, [['egg', 1]])
    const meal = await createMeal(USER, 'breakfast', DATE)
    await expect(addRecipeToMeal(meal.id, recipe, 0)).rejects.toBeInstanceOf(NutritionError)
    await expect(addRecipeEntryToMeal(meal.id, recipe.id, -1)).rejects.toBeInstanceOf(NutritionError)
    expect(fake.rowsOf('meal_foods')).toEqual([])
    expect(fake.rowsOf('meal_recipes')).toEqual([])
  })

  it('une recette reste cohérente après rechargement', async () => {
    const recipe = await createRecipe('bowl', 3, [['rice', 250.5], ['chicken', 180]])
    const meal = await createMeal(USER, 'lunch', DATE)
    await addRecipeEntryToMeal(meal.id, recipe.id, 1.5)
    const fromMemory = calculateRecipeNutrition(recipe, 1.5)
    const fromReload = calculateDailyNutrition(reloadMeals())
    for (const key of ['calories', 'proteins', 'carbs', 'fats']) expect(fromReload[key]).toBeCloseTo(fromMemory[key], 10)
  })
})
