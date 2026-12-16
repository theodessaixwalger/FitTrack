-- FitTrack — Modification des séries d'une séance terminée
-- Prérequis : 20261215_workout_sessions.sql déjà appliquée.
--
-- La politique UPDATE d'origine n'autorisait la modification des séries que dans une séance
-- en cours. Elle est remplacée par une politique limitée au propriétaire, quel que soit le statut
-- de la séance, pour pouvoir corriger une séance terminée.
-- Inchangé : la séance elle-même (statut, dates, durée) reste non modifiable une fois terminée,
-- l'ajout et la suppression de séries restent réservés aux séances en cours, et la suppression
-- d'une séance terminée était déjà permise (« Sessions: delete own », séries en cascade).
-- Les contraintes CHECK (série effectuée cohérente avec son type) continuent de s'appliquer.
-- Aucune donnée n'est modifiée. Rejouable sans effet de bord.

BEGIN;

DROP POLICY IF EXISTS "Session sets: update in own session in progress" ON workout_session_sets;
DROP POLICY IF EXISTS "Session sets: update in own session" ON workout_session_sets;
CREATE POLICY "Session sets: update in own session" ON workout_session_sets
  FOR UPDATE USING (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM workout_sessions s WHERE s.id = session_id AND s.user_id = auth.uid())
  )
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM workout_sessions s WHERE s.id = session_id AND s.user_id = auth.uid())
  );

COMMIT;

-- ---------------------------------------------------------------------------
-- Retour arrière : séries modifiables uniquement pendant la séance
-- ---------------------------------------------------------------------------
-- BEGIN;
-- DROP POLICY IF EXISTS "Session sets: update in own session" ON workout_session_sets;
-- CREATE POLICY "Session sets: update in own session in progress" ON workout_session_sets
--   FOR UPDATE USING (
--     user_id = auth.uid()
--     AND EXISTS (SELECT 1 FROM workout_sessions s
--                 WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress')
--   )
--   WITH CHECK (
--     user_id = auth.uid()
--     AND EXISTS (SELECT 1 FROM workout_sessions s
--                 WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress')
--   );
-- COMMIT;
