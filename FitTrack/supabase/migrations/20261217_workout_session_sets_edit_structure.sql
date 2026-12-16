-- FitTrack — Ajout et suppression de séries dans une séance terminée
-- Prérequis : 20261215_workout_sessions.sql déjà appliquée.
--
-- Les politiques INSERT et DELETE d'origine n'autorisaient ces opérations que dans une séance en cours.
-- Elles sont remplacées par des politiques limitées au propriétaire de la séance, quel que soit son statut,
-- pour pouvoir ajouter un exercice ou une série oubliés après avoir terminé la séance.
-- Inchangé : la séance elle-même (statut, dates, durée), la correction des valeurs (20261216),
-- et la suppression de séance (cascade). Les contraintes CHECK continuent de s'appliquer.
-- Aucune donnée n'est modifiée. Rejouable sans effet de bord.

BEGIN;

DROP POLICY IF EXISTS "Session sets: insert into own session in progress" ON workout_session_sets;
DROP POLICY IF EXISTS "Session sets: insert into own session" ON workout_session_sets;
CREATE POLICY "Session sets: insert into own session" ON workout_session_sets
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM workout_sessions s WHERE s.id = session_id AND s.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "Session sets: delete in own session in progress" ON workout_session_sets;
DROP POLICY IF EXISTS "Session sets: delete in own session" ON workout_session_sets;
CREATE POLICY "Session sets: delete in own session" ON workout_session_sets
  FOR DELETE USING (
    user_id = auth.uid()
    AND EXISTS (SELECT 1 FROM workout_sessions s WHERE s.id = session_id AND s.user_id = auth.uid())
  );

COMMIT;

-- ---------------------------------------------------------------------------
-- Retour arrière : ajout et suppression réservés aux séances en cours
-- ---------------------------------------------------------------------------
-- BEGIN;
-- DROP POLICY IF EXISTS "Session sets: insert into own session" ON workout_session_sets;
-- CREATE POLICY "Session sets: insert into own session in progress" ON workout_session_sets
--   FOR INSERT WITH CHECK (
--     user_id = auth.uid()
--     AND EXISTS (SELECT 1 FROM workout_sessions s
--                 WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress')
--   );
-- DROP POLICY IF EXISTS "Session sets: delete in own session" ON workout_session_sets;
-- CREATE POLICY "Session sets: delete in own session in progress" ON workout_session_sets
--   FOR DELETE USING (
--     user_id = auth.uid()
--     AND EXISTS (SELECT 1 FROM workout_sessions s
--                 WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress')
--   );
-- COMMIT;
