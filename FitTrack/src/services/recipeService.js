import { supabase } from '../config/supabase'
import { NUTRIENT_KEYS, NutritionError, cleanNumber, parseQuantity, scaleFoodNutrition, sumNutrition } from '../utils/nutritionMath'

// Récupérer toutes les recettes de l'utilisateur
export const getRecipes = async (userId) => {
  const { data, error } = await supabase
    .from('recipes')
    .select(`
      *,
      recipe_ingredients (
        *,
        foods (*)
      )
    `)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (error) throw error
  return data
}

// Créer une nouvelle recette
export const createRecipe = async (userId, { name, description, servings = 1 }) => {
  const { data, error } = await supabase
    .from('recipes')
    .insert([{ user_id: userId, name, description, servings }])
    .select()
    .single()

  if (error) throw error
  return data
}

// Mettre à jour une recette existante (infos + ingrédients)
export const updateRecipe = async (recipeId, { name, description, servings }) => {
  const { data, error } = await supabase
    .from('recipes')
    .update({ name, description, servings, updated_at: new Date().toISOString() })
    .eq('id', recipeId)
    .select()
    .single()

  if (error) throw error
  return data
}

// Supprimer tous les ingrédients d'une recette (avant remplacement)
export const clearRecipeIngredients = async (recipeId) => {
  const { error } = await supabase
    .from('recipe_ingredients')
    .delete()
    .eq('recipe_id', recipeId)

  if (error) throw error
}

// Ajouter un ingrédient à une recette
export const addIngredientToRecipe = async (recipeId, foodId, quantity) => {
  const qty = parseQuantity(quantity)
  if (qty === null) throw new NutritionError('INVALID_QUANTITY', "La quantité d'un ingrédient doit être un nombre supérieur à zéro.")
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .insert([{ recipe_id: recipeId, food_id: foodId, quantity: qty }])
    .select(`*, foods (*)`)
    .single()

  if (error) throw error
  return data
}

// Retirer un ingrédient d'une recette
export const removeIngredientFromRecipe = async (ingredientId) => {
  const { error } = await supabase
    .from('recipe_ingredients')
    .delete()
    .eq('id', ingredientId)

  if (error) throw error
}

// Supprimer une recette (cascade supprime aussi les ingrédients)
export const deleteRecipe = async (recipeId) => {
  const { error } = await supabase
    .from('recipes')
    .delete()
    .eq('id', recipeId)

  if (error) throw error
}

// Valeurs de la recette entière ; un ingrédient inexploitable est signalé, pas compté comme 0
export const calculateRecipeTotals = (recipe) =>
  sumNutrition((recipe?.recipe_ingredients || []).map((ing) => scaleFoodNutrition(ing.foods, ing.quantity)))

// Valeurs pour `servings` portions d'une recette de `recipe.servings` portions (facteur appliqué une seule fois).
// null si la recette ou le nombre de portions est inexploitable.
export const calculateRecipeNutrition = (recipe, servings = 1) => {
  const eaten = parseQuantity(servings)
  if (!recipe || eaten === null) return null
  const portions = parseQuantity(recipe.servings) ?? 1
  const totals = calculateRecipeTotals(recipe)
  const out = { unknownItems: totals.unknownItems }
  for (const key of NUTRIENT_KEYS) out[key] = (totals[key] * eaten) / portions
  return out
}

// Ajouter tous les aliments d'une recette à un repas (une ligne meal_foods par ingrédient)
export const addRecipeToMeal = async (mealId, recipe, servings = 1) => {
  if (!recipe?.recipe_ingredients?.length) return

  const eaten = parseQuantity(servings)
  if (eaten === null) throw new NutritionError('INVALID_QUANTITY', 'Le nombre de portions doit être un nombre supérieur à zéro.')
  const portions = parseQuantity(recipe.servings) ?? 1

  // Pas d'arrondi : 0,5 œuf × 0,5 portion doit rester 0,25 œuf
  const inserts = recipe.recipe_ingredients.map((ingredient) => {
    const quantity = parseQuantity(ingredient.quantity)
    if (quantity === null) throw new NutritionError('INVALID_QUANTITY', `Quantité invalide pour « ${ingredient.foods?.name ?? 'un ingrédient'} ».`)
    return { meal_id: mealId, food_id: ingredient.food_id, quantity: cleanNumber((quantity * eaten) / portions) }
  })

  const { error } = await supabase
    .from('meal_foods')
    .insert(inserts)

  if (error) throw error
}
