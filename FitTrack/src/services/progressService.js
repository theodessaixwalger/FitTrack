import { supabase } from '../config/supabase';
import { addDaysToDateKey, getLocalDateKey, startOfLocalDay } from '../utils/dateUtils';
import { validateBodyWeight } from '../utils/weightProgress';

// Source de vérité du poids actuel : la dernière pesée (weight_progress, triée par recorded_at).
// user_profiles.current_weight n'en est qu'une copie, resynchronisée après chaque ajout ou
// suppression ; il ne sert d'affichage que s'il n'existe aucune pesée.

const getCurrentUserId = async () => {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw error;
  if (!user) throw new Error('Utilisateur non connecté');
  return user.id;
};

// Plus récent recorded_at d'abord ; en cas d'égalité exacte, l'id départage
const fetchLatestWeight = async (userId) => {
  const { data, error } = await supabase
    .from('weight_progress')
    .select('*')
    .eq('user_id', userId)
    .order('recorded_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
};

export const getLatestWeight = async () => fetchLatestWeight(await getCurrentUserId());

// Poids à afficher : dernière pesée, sinon valeur du profil, sinon null
export const resolveCurrentWeight = (latestEntry, profile) => {
  if (latestEntry?.weight != null) return Number(latestEntry.weight);
  const fromProfile = profile?.current_weight;
  return fromProfile === null || fromProfile === undefined || fromProfile === '' ? null : Number(fromProfile);
};

// Recopie la dernière pesée dans le profil. Sans pesée, le profil garde sa valeur.
// Ne lève jamais : un échec est renvoyé pour être signalé, la pesée restant prioritaire à l'affichage.
async function syncProfileWeight(userId) {
  try {
    const latest = await fetchLatestWeight(userId);
    if (!latest) return { profileSynced: true, syncError: null };
    const { error } = await supabase
      .from('user_profiles')
      .update({ current_weight: latest.weight, updated_at: new Date().toISOString() })
      .eq('user_id', userId);
    if (error) throw error;
    return { profileSynced: true, syncError: null };
  } catch (syncError) {
    console.error('Synchronisation du poids du profil impossible:', syncError);
    return { profileSynced: false, syncError };
  }
}

// Ajoute une pesée (en kg) datée de maintenant, puis synchronise le profil.
// Lève si la valeur est invalide ou si l'insertion échoue (rien n'est alors écrit).
export const saveWeightProgress = async (weight, notes = '') => {
  const { kg, error: validationError } = validateBodyWeight(weight);
  if (validationError) throw new Error(validationError);

  const userId = await getCurrentUserId();
  const { data: entry, error } = await supabase
    .from('weight_progress')
    .insert([{ user_id: userId, weight: kg, notes, recorded_at: new Date().toISOString() }])
    .select()
    .single();
  if (error) throw error;

  return { entry, ...(await syncProfileWeight(userId)) };
};

// Pesées depuis le début du jour local, `days` jours avant aujourd'hui
export const getWeightProgress = async (days = 30) => {
  const userId = await getCurrentUserId();
  const start = startOfLocalDay(addDaysToDateKey(getLocalDateKey(), -days));

  const { data, error } = await supabase
    .from('weight_progress')
    .select('*')
    .eq('user_id', userId)
    .gte('recorded_at', start.toISOString())
    .order('recorded_at', { ascending: true })
    .order('id', { ascending: true });

  if (error) throw error;
  return data || [];
};

// Supprime une pesée de l'utilisateur connecté, puis recalcule le poids du profil
export const deleteWeightProgress = async (id) => {
  const userId = await getCurrentUserId();
  const { data, error } = await supabase
    .from('weight_progress')
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id');

  if (error) throw error;
  if (!data || data.length === 0) return { deleted: false, profileSynced: true, syncError: null };
  return { deleted: true, ...(await syncProfileWeight(userId)) };
};
