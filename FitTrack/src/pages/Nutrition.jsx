import { useState, useEffect, useRef } from 'react'
import { Plus, Trash, Gear, ChefHat, CookingPot, SunHorizon, Sun, MoonStars, Cookie } from '@phosphor-icons/react'
import { useNavigate } from 'react-router-dom'
import AddFoodModal from '../components/AddFoodModal'
import EditMacrosModal from '../components/EditMacrosModal'
import { createMeal, addFoodToMeal, removeFoodFromMeal, addRecipeEntryToMeal, removeRecipeFromMeal } from '../services/mealService'
import { calculateRecipeNutrition } from '../services/recipeService'
import { NutritionError, formatQuantity, scaleFoodNutrition } from '../utils/nutritionMath'
import { useNutrition } from '../context/NutritionContext'
import { useAuth } from '../context/AuthContext'

function Nutrition() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const {
    meals,
    dailyNutrition,
    loading,
    today,
    calorieGoal,
    proteinGoal,
    carbsGoal,
    fatsGoal,
    refreshNutrition,
    calculateProgress,
    getRemainingCalories,
    updateNutritionGoals
  } = useNutrition()

  // Le mobile décharge parfois la page quand on change d'app (mémoire faible) :
  // on garde la modal ouverte en sessionStorage pour la restaurer au retour.
  const MODAL_STATE_KEY = 'fittrack_nutrition_add_modal'
  const savedModalState = (() => {
    try {
      const saved = sessionStorage.getItem(MODAL_STATE_KEY)
      return saved ? JSON.parse(saved) : null
    } catch {
      return null
    }
  })()

  const [isModalOpen, setIsModalOpen] = useState(savedModalState?.isModalOpen || false)
  const [isMacrosModalOpen, setIsMacrosModalOpen] = useState(false)
  const [selectedMealType, setSelectedMealType] = useState(savedModalState?.selectedMealType || null)
  const [deletingItem, setDeletingItem] = useState(null)

  useEffect(() => {
    try {
      if (isModalOpen) {
        sessionStorage.setItem(MODAL_STATE_KEY, JSON.stringify({ isModalOpen, selectedMealType }))
      } else {
        sessionStorage.removeItem(MODAL_STATE_KEY)
      }
    } catch {
      // sessionStorage indisponible (navigation privée, quota) : état simplement non sauvegardé
    }
  }, [isModalOpen, selectedMealType])

  // Ajouter plusieurs aliments/recettes d'affilée peut déclencher deux appels
  // avant que le premier `refreshNutrition` n'ait mis `meals` à jour : ce cache
  // évite de créer deux repas en double pour le même type/jour dans ce cas.
  const pendingMealsRef = useRef({})

  const getOrCreateMeal = async (mealType) => {
    const existing = meals.find(m => m.meal_type === mealType)
    if (existing) return existing
    const key = `${today}:${mealType}`
    if (!pendingMealsRef.current[key]) {
      pendingMealsRef.current[key] = createMeal(user.id, mealType, today).catch((error) => {
        delete pendingMealsRef.current[key] // permettre un nouvel essai après un échec
        throw error
      })
    }
    return pendingMealsRef.current[key]
  }

  // `quantity` : quantité consommée, dans l'unité de référence de l'aliment (serving_unit)
  const handleAddFood = async (food, quantity) => {
    try {
      const meal = await getOrCreateMeal(selectedMealType)
      await addFoodToMeal(meal.id, food.id, quantity)
      await refreshNutrition()
    } catch (error) {
      console.error('Erreur ajout aliment:', error)
      alert(error instanceof NutritionError ? error.message : "Impossible d'ajouter l'aliment. Réessaie dans un instant.")
    }
  }

  const handleAddRecipe = async (recipe, servings = 1) => {
    try {
      const meal = await getOrCreateMeal(selectedMealType)
      await addRecipeEntryToMeal(meal.id, recipe.id, servings)
      await refreshNutrition()
    } catch (error) {
      console.error('Erreur ajout recette:', error)
      alert(error instanceof NutritionError ? error.message : "Impossible d'ajouter la recette. Réessaie dans un instant.")
    }
  }

  const handleDeleteFood = async (mealFoodId) => {
    try {
      setDeletingItem(mealFoodId)
      await removeFoodFromMeal(mealFoodId)
      await refreshNutrition()
    } catch (error) {
      console.error('Erreur suppression aliment:', error)
    } finally {
      setDeletingItem(null)
    }
  }

  const handleDeleteRecipe = async (mealRecipeId) => {
    try {
      setDeletingItem(mealRecipeId)
      await removeRecipeFromMeal(mealRecipeId)
      await refreshNutrition()
    } catch (error) {
      console.error('Erreur suppression recette:', error)
    } finally {
      setDeletingItem(null)
    }
  }

  const handleUpdateMacros = async (newGoals) => {
    await updateNutritionGoals(newGoals)
  }

  const openModalForMeal = (mealType) => {
    setSelectedMealType(mealType)
    setIsModalOpen(true)
  }

  const getMealsByType = (type) => {
    return meals.filter(m => m.meal_type === type)
  }

  // Helper d'affichage : pourcentage borné pour les anneaux de progression
  const ringPct = (value, goal) =>
    goal > 0 ? Math.min((value / goal) * 100, 100) : 0

  const MealSection = ({ title, emoji, mealType }) => {
    const mealData = getMealsByType(mealType)
    const hasMeals = mealData.length > 0 && mealData.some(m =>
      m.meal_foods.length > 0 || (m.meal_recipes && m.meal_recipes.length > 0)
    )

    return (
      <div className="section span-6">
        <div className="section-header">
          <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
            <span style={{ color: 'var(--accent)', display: 'flex' }}>{emoji}</span>
            {title}
          </h2>
          <button
            onClick={() => openModalForMeal(mealType)}
            className="icon-btn icon-btn-accent"
          >
            <Plus weight="bold" size={19} />
          </button>
        </div>

        {hasMeals ? (
          <div className="card">
            <div className="card-body" style={{ padding: '10px' }}>
              {mealData.map((meal) => (
                <>
                  {/* Aliments individuels */}
                  {meal.meal_foods.map((mealFood) => {
                    // null : aliment ou quantité inexploitable, affiché "?" et exclu des totaux
                    const n = scaleFoodNutrition(mealFood.foods, mealFood.quantity)
                    const fmt = (v) => (n ? Math.round(v) : '?')
                    return (
                    <div
                      key={`food-${mealFood.id}`}
                      className="meal-row"
                      style={{ opacity: deletingItem === mealFood.id ? 0.5 : 1 }}
                    >
                      <div className="meal-row-main">
                        <div className="meal-row-head">
                          <h3 className="meal-row-name">{mealFood.foods?.name ?? 'Aliment introuvable'}</h3>
                          <div className="meal-row-kcal">
                            {fmt(n?.calories)}
                            <span>kcal</span>
                          </div>
                        </div>

                        <div className="meal-row-meta">
                          <span>{formatQuantity(mealFood.quantity, mealFood.foods?.serving_unit)}</span>
                          {mealFood.foods?.brand && (
                            <>
                              <span style={{ opacity: 0.5 }}>•</span>
                              <span className="truncate">{mealFood.foods.brand}</span>
                            </>
                          )}
                        </div>

                        <div className="macro-badges">
                          <span className="macro-badge badge-pro">
                            P {fmt(n?.proteins)}g
                          </span>
                          <span className="macro-badge badge-car">
                            G {fmt(n?.carbs)}g
                          </span>
                          <span className="macro-badge badge-fat">
                            L {fmt(n?.fats)}g
                          </span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleDeleteFood(mealFood.id)}
                        disabled={deletingItem === mealFood.id}
                        className="btn-remove"
                        style={{ opacity: deletingItem === mealFood.id ? 0.5 : 1 }}
                      >
                        {deletingItem === mealFood.id ? (
                          <div style={{ width: '20px', height: '20px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.6s linear infinite' }} />
                        ) : (
                          <Trash size={18} />
                        )}
                      </button>
                    </div>
                    )
                  })}

                  {/* Recettes */}
                  {(meal.meal_recipes || []).map((mealRecipe) => {
                    const recipe = mealRecipe.recipes
                    const computed = calculateRecipeNutrition(recipe, mealRecipe.servings)
                    // Recette inexploitable : "?" plutôt qu'un 0 présenté comme certain
                    const nutrition = computed ?? { calories: NaN, proteins: NaN, carbs: NaN, fats: NaN }
                    const fmt = (v) => (Number.isFinite(v) ? Math.round(v) : '?')
                    return (
                      <div
                        key={`recipe-${mealRecipe.id}`}
                        className="meal-row meal-row-recipe"
                        style={{ opacity: deletingItem === mealRecipe.id ? 0.5 : 1 }}
                      >
                        <div className="meal-row-main">
                          <div className="meal-row-head">
                            <h3 className="meal-row-name" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <CookingPot size={15} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                              <span className="truncate">{recipe.name}</span>
                            </h3>
                            <div className="meal-row-kcal">
                              {fmt(nutrition.calories)}
                              <span>kcal</span>
                            </div>
                          </div>

                          <div className="meal-row-meta">
                            <span>{mealRecipe.servings} portion{mealRecipe.servings > 1 ? 's' : ''}</span>
                            {(() => {
                              // Affichage : 2 premiers ingredients + compte du reste.
                              // Repli sur la description si la recette n'en liste aucun.
                              const ingredients = recipe.recipe_ingredients || []
                              const shown = ingredients.slice(0, 2).map(i => i.foods?.name).filter(Boolean)
                              const rest = ingredients.length - shown.length

                              if (shown.length === 0) {
                                return recipe.description ? (
                                  <>
                                    <span style={{ opacity: 0.4 }}>•</span>
                                    <span className="truncate">{recipe.description}</span>
                                  </>
                                ) : null
                              }

                              return (
                                <>
                                  <span style={{ opacity: 0.4 }}>•</span>
                                  <span className="truncate">{shown.join(' • ')}</span>
                                  {rest > 0 && <span className="chip-more">+{rest}</span>}
                                </>
                              )
                            })()}
                          </div>

                          <div className="macro-badges">
                            <span className="macro-badge badge-pro">P {fmt(nutrition.proteins)}g</span>
                            <span className="macro-badge badge-car">G {fmt(nutrition.carbs)}g</span>
                            <span className="macro-badge badge-fat">L {fmt(nutrition.fats)}g</span>
                          </div>
                        </div>

                        <button
                          onClick={() => handleDeleteRecipe(mealRecipe.id)}
                          disabled={deletingItem === mealRecipe.id}
                          className="btn-remove"
                          style={{ opacity: deletingItem === mealRecipe.id ? 0.5 : 1 }}
                        >
                          {deletingItem === mealRecipe.id ? (
                            <div style={{ width: '20px', height: '20px', border: '2px solid currentColor', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.6s linear infinite' }} />
                          ) : (
                            <Trash size={18} />
                          )}
                        </button>
                      </div>
                    )
                  })}
                </>
              ))}
            </div>
          </div>
        ) : (
          <div style={{
            padding: '28px',
            textAlign: 'center',
            color: 'var(--text-tertiary)',
            fontSize: '13px',
            fontWeight: '600',
            background: 'var(--surface)',
            borderRadius: 'var(--r-lg)',
            border: '1px dashed var(--border-strong)'
          }}>
            Aucun aliment ajouté
          </div>
        )}
      </div>
    )
  }

  if (loading) {
    return (
      <div className="page">
        <div style={{
          textAlign: 'center',
          padding: '40px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '16px'
        }}>
          <div style={{
            width: '44px',
            height: '44px',
            border: '3px solid rgba(255,255,255,0.08)',
            borderTopColor: 'var(--accent)',
            borderRadius: '50%',
            animation: 'spin 0.8s linear infinite'
          }} />
          <div style={{
            color: 'var(--text-tertiary)',
            fontWeight: '700',
            fontSize: '12px',
            letterSpacing: '1px',
            textTransform: 'uppercase'
          }}>
            Chargement...
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page">
      <div className="page-header">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h1>Nutrition</h1>
            <p className="subtitle">Suivez votre alimentation quotidienne</p>
          </div>
          <button
            onClick={() => navigate('/recipes')}
            className="cta cta-ghost cta-compact"
          >
            <ChefHat size={16} />
            Recettes
          </button>
        </div>
      </div>

      <div className="page-content bento">
        {/* Hero Card - Calories du jour */}
        <div className="hero-card glow-card glow-cal span-6">
          <div className="hero-layout">
            <div
              className="ring ring-glow hero-ring"
              style={{ '--ring-pct': calculateProgress() }}
            >
              <div className="ring-content">
                <span className="ring-value">{Math.round(calculateProgress())}</span>
                <span className="ring-unit">%</span>
              </div>
            </div>

            <div className="hero-meta">
              <div className="label">Calories aujourd'hui</div>
              <div className="value">{Math.round(dailyNutrition.calories)}</div>
              <div className="unit">/ {calorieGoal.toLocaleString()} kcal</div>
            </div>
          </div>

          {dailyNutrition.unknownItems > 0 && (
            <div role="alert" className="hero-note" style={{ color: 'var(--warning)' }}>
              {dailyNutrition.unknownItems} élément{dailyNutrition.unknownItems > 1 ? 's' : ''} sans valeurs nutritionnelles fiables : non compté{dailyNutrition.unknownItems > 1 ? 's' : ''} dans les totaux.
            </div>
          )}

          <div className={`hero-note ${getRemainingCalories() > 0 ? '' : 'is-done'}`}>
            {getRemainingCalories() > 0
              ? `Plus que ${Math.round(getRemainingCalories())} kcal pour atteindre votre objectif 🎯`
              : `Objectif atteint ! 🎉`
            }
          </div>
        </div>

        {/* Macros avec bouton de modification */}
        <div className="section span-6">
          <div className="section-header">
            <h2 className="section-title">Macronutriments</h2>
            <button
              onClick={() => setIsMacrosModalOpen(true)}
              className="icon-btn icon-btn-ghost"
            >
              <Gear size={18} />
            </button>
          </div>
          <div className="macros-grid">
            <div className="macro-item macro-protein glow-card glow-pro">
              <div
                className="ring macro-circle"
                style={{ '--ring-pct': ringPct(dailyNutrition.proteins, proteinGoal) }}
              >
                <div className="ring-content">
                  <span className="ring-value">{Math.round(dailyNutrition.proteins)}</span>
                  <span className="ring-unit">g</span>
                </div>
              </div>
              <div className="macro-value">{Math.round(dailyNutrition.proteins)} / {proteinGoal}g</div>
              <div className="macro-label">Protéines</div>
            </div>
            <div className="macro-item macro-carbs glow-card glow-car">
              <div
                className="ring macro-circle"
                style={{ '--ring-pct': ringPct(dailyNutrition.carbs, carbsGoal) }}
              >
                <div className="ring-content">
                  <span className="ring-value">{Math.round(dailyNutrition.carbs)}</span>
                  <span className="ring-unit">g</span>
                </div>
              </div>
              <div className="macro-value">{Math.round(dailyNutrition.carbs)} / {carbsGoal}g</div>
              <div className="macro-label">Glucides</div>
            </div>
            <div className="macro-item macro-fats glow-card glow-fat">
              <div
                className="ring macro-circle"
                style={{ '--ring-pct': ringPct(dailyNutrition.fats, fatsGoal) }}
              >
                <div className="ring-content">
                  <span className="ring-value">{Math.round(dailyNutrition.fats)}</span>
                  <span className="ring-unit">g</span>
                </div>
              </div>
              <div className="macro-value">{Math.round(dailyNutrition.fats)} / {fatsGoal}g</div>
              <div className="macro-label">Lipides</div>
            </div>
          </div>
        </div>

        {/* Sections de repas */}
        <MealSection title="Petit-déjeuner" emoji={<SunHorizon size={16} />} mealType="breakfast" />
        <MealSection title="Déjeuner" emoji={<Sun size={16} />} mealType="lunch" />
        <MealSection title="Dîner" emoji={<MoonStars size={16} />} mealType="dinner" />
        <MealSection title="Collations" emoji={<Cookie size={16} />} mealType="snack" />
      </div>

      <AddFoodModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onAddFood={handleAddFood}
        onAddRecipe={handleAddRecipe}
        userId={user?.id}
      />

      <EditMacrosModal
        isOpen={isMacrosModalOpen}
        onClose={() => setIsMacrosModalOpen(false)}
        currentGoals={{
          calorieGoal,
          proteinGoal,
          carbsGoal,
          fatsGoal
        }}
        onSave={handleUpdateMacros}
      />
    </div>
  )
}

export default Nutrition
