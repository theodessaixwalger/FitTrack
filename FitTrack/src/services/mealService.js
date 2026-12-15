import { supabase } from '../config/supabase'
import { getLocalDateKey } from '../utils/dateUtils'
import { NutritionError, parseQuantity, scaleFoodNutrition, sumNutrition } from '../utils/nutritionMath'
import { calculateRecipeNutrition } from './recipeService'

// Récupérer les repas d'un jour spécifique
export const getMealsByDate = async (userId, date) => {
  const { data, error } = await supabase
    .from('meals')
    .select(`
      *,
      meal_foods (
        *,
        foods (*)
      ),
      meal_recipes (
        *,
        recipes (
          *,
          recipe_ingredients (
            *,
            foods (*)
          )
        )
      )
    `)
    .eq('user_id', userId)
    .eq('date', date)
    .order('created_at')
  
  if (error) throw error
  return data
}

// Créer un nouveau repas
export const createMeal = async (userId, mealType, date = getLocalDateKey()) => {
  const { data, error } = await supabase
    .from('meals')
    .insert([{
      user_id: userId,
      meal_type: mealType,
      date: date
    }])
    .select()
    .single()
  
  if (error) throw error
  return data
}

// Quantité consommée, dans l'unité de référence de l'aliment (serving_unit)
const requireQuantity = (quantity, label = 'La quantité') => {
  const qty = parseQuantity(quantity)
  if (qty === null) throw new NutritionError('INVALID_QUANTITY', `${label} doit être un nombre supérieur à zéro.`)
  return qty
}

// Ajouter un aliment à un repas ; `quantity` est dans l'unité de référence de l'aliment
export const addFoodToMeal = async (mealId, foodId, quantity) => {
  const { data, error } = await supabase
    .from('meal_foods')
    .insert([{
      meal_id: mealId,
      food_id: foodId,
      quantity: requireQuantity(quantity)
    }])
    .select()
    .single()
  
  if (error) throw error
  return data
}

// Retirer un aliment d'un repas
export const removeFoodFromMeal = async (mealFoodId) => {
  const { error } = await supabase
    .from('meal_foods')
    .delete()
    .eq('id', mealFoodId)
  
  if (error) throw error
}

// Ajouter une recette à un repas (stockée comme entrée unique)
export const addRecipeEntryToMeal = async (mealId, recipeId, servings = 1) => {
  const { data, error } = await supabase
    .from('meal_recipes')
    .insert([{ meal_id: mealId, recipe_id: recipeId, servings: requireQuantity(servings, 'Le nombre de portions') }])
    .select(`
      *,
      recipes (
        *,
        recipe_ingredients (*, foods (*))
      )
    `)
    .single()
  
  if (error) throw error
  return data
}

// Retirer une recette d'un repas
export const removeRecipeFromMeal = async (mealRecipeId) => {
  const { error } = await supabase
    .from('meal_recipes')
    .delete()
    .eq('id', mealRecipeId)
  
  if (error) throw error
}

// Mettre à jour la quantité d'un aliment dans un repas
export const updateMealFoodQuantity = async (mealFoodId, quantity) => {
  const { data, error } = await supabase
    .from('meal_foods')
    .update({ quantity: requireQuantity(quantity) })
    .eq('id', mealFoodId)
    .select()
    .single()
  
  if (error) throw error
  return data
}

// Supprimer un repas complet
export const deleteMeal = async (mealId) => {
  const { error } = await supabase
    .from('meals')
    .delete()
    .eq('id', mealId)
  
  if (error) throw error
}

// Calculer les totaux nutritionnels d'un repas (aliments + recettes), sans arrondi.
// Un aliment ou une recette inexploitable n'est pas compté comme 0 : il est signalé dans unknownItems.
export const calculateMealNutrition = (meal) =>
  sumNutrition([
    ...(meal?.meal_foods || []).map((mealFood) => scaleFoodNutrition(mealFood.foods, mealFood.quantity)),
    ...(meal?.meal_recipes || []).map((mealRecipe) => calculateRecipeNutrition(mealRecipe.recipes, mealRecipe.servings))
  ])

// Calculer les totaux nutritionnels de la journée (somme des valeurs non arrondies)
export const calculateDailyNutrition = (meals) => sumNutrition((meals || []).map(calculateMealNutrition))
