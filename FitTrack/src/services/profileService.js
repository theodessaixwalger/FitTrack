import { supabase } from '../config/supabase'
import { saveWeightProgress } from './progressService'
import { isSameWeight, validateBodyWeight } from '../utils/weightProgress'
import { FITNESS_GOALS, getFitnessGoalLabel } from '../utils/fitnessGoals'

// Créer ou mettre à jour le profil
export async function saveUserProfile(profileData) {
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError) {
      console.error('Auth error:', authError)
      throw new Error('Erreur d\'authentification')
    }

    if (!user) throw new Error('Utilisateur non connecté')

    // Mettre à jour les métadonnées utilisateur
    const fullName = `${profileData.first_name} ${profileData.last_name}`;
    await supabase.auth.updateUser({
      data: { full_name: fullName }
    });

    const profileToSave = {
      user_id: user.id,
      ...profileData,
      onboarding_completed: true,
      updated_at: new Date().toISOString()
    }



    const { data, error } = await supabase
      .from('user_profiles')
      .upsert(profileToSave, {
        onConflict: 'user_id'
      })
      .select()
      .single()

    if (error) {
      console.error('Upsert error:', error)
      throw error
    }


    return data
  } catch (error) {
    console.error('Erreur sauvegarde profil:', error)
    throw error
  }
}

// Récupérer le profil utilisateur
export async function getUserProfile() {
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError) {
      console.error('Auth error:', authError)
      throw new Error('Erreur d\'authentification')
    }

    if (!user) {

      throw new Error('Utilisateur non connecté')
    }

    const { data, error } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle()

    if (error) {
      console.error('Profile fetch error:', error)
      throw error
    }

    return data
  } catch (error) {
    console.error('Erreur récupération profil:', error)
    throw error
  }
}

// Mettre à jour le profil utilisateur (fonction spécifique pour l'édition)
export async function updateUserProfile(updates) {
  try {
    const { data: { user }, error: authError } = await supabase.auth.getUser()

    if (authError) {
      console.error('Auth error:', authError)
      throw new Error('Erreur d\'authentification')
    }

    if (!user) throw new Error('Utilisateur non connecté')

    // Mettre à jour les métadonnées utilisateur si nom/prénom changent
    if (updates.first_name || updates.last_name) {
      const fullName = `${updates.first_name} ${updates.last_name}`;
      await supabase.auth.updateUser({
        data: { full_name: fullName }
      });
    }

    const profileToUpdate = {
      ...updates,
      updated_at: new Date().toISOString()
    }

    const { data, error } = await supabase
      .from('user_profiles')
      .update(profileToUpdate)
      .eq('user_id', user.id)
      .select()
      .single()

    if (error) {
      console.error('Update error:', error)
      throw error
    }


    return data
  } catch (error) {
    console.error('Erreur mise à jour profil:', error)
    throw error
  }
}

// Sauvegarde de la fiche profil. Un poids modifié devient une nouvelle pesée, écrite en premier :
// - saisie invalide          -> rien n'est écrit, { validationError }
// - pesée refusée            -> rien n'est écrit, l'erreur est levée
// - pesée ok, profil refusé  -> { weightRecorded: true, profileSaved: false, error }
// `displayedWeight` est le poids affiché (dernière pesée, sinon profil) : sans changement, aucune pesée.
export async function saveProfileEdits(updates, displayedWeight) {
  const { current_weight, ...profileUpdates } = updates

  // user_profiles_fitness_goal_check n'accepte que les 4 objectifs canoniques, et PostgreSQL vérifie
  // la ligne entière à chaque UPDATE : un ancien objectif (get_fit) ferait échouer toute modification.
  // On le signale avant toute écriture, sans jamais le remplacer à la place de l'utilisateur.
  if (profileUpdates.fitness_goal === '' || profileUpdates.fitness_goal == null) {
    delete profileUpdates.fitness_goal // « Sélectionner... » : objectif existant inchangé
  } else if (!FITNESS_GOALS.some((g) => g.value === profileUpdates.fitness_goal)) {
    return {
      profileSaved: false,
      weightRecorded: false,
      validationError: `L'objectif « ${getFitnessGoalLabel(profileUpdates.fitness_goal)} » n'est plus accepté. Choisis l'un des objectifs proposés pour enregistrer ton profil.`
    }
  }
  const weightInput = String(current_weight ?? '').trim().replace(',', '.')
  const weightChanged = weightInput !== '' && !isSameWeight(weightInput, displayedWeight)

  let weightResult = null
  if (weightChanged) {
    const { kg, error } = validateBodyWeight(weightInput)
    if (error) return { profileSaved: false, weightRecorded: false, validationError: error }
    weightResult = await saveWeightProgress(kg)
    // Rattrape une synchronisation qui aurait échoué juste avant
    profileUpdates.current_weight = kg
  }

  try {
    const profile = await updateUserProfile(profileUpdates)
    return { profile, profileSaved: true, weightRecorded: Boolean(weightResult), weightEntry: weightResult?.entry ?? null }
  } catch (error) {
    if (!weightResult) throw error
    return { profileSaved: false, weightRecorded: true, weightEntry: weightResult.entry, error }
  }
}
