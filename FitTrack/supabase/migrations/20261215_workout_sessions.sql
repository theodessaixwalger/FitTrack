-- FitTrack — Phase 02 : séances réellement effectuées
-- Migration additive : crée deux tables, ne modifie ni ne supprime aucune donnée existante
-- (exercise_history, workout_programs, program_days, day_exercises, exercise_sets restent intacts).
-- À exécuter une seule fois dans l'éditeur SQL de Supabase.

-- ---------------------------------------------------------------------------
-- 1. Séances
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  -- Références indicatives (texte, sans clé étrangère) : supprimer ou modifier le
  -- programme ne doit jamais toucher aux séances déjà commencées ou terminées.
  program_id TEXT,
  program_day_id TEXT,
  -- Photographie du programme au démarrage : { program_name, day_name, exercises: [...] }
  plan JSONB NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT workout_sessions_completion_consistent CHECK (
    (status = 'in_progress' AND completed_at IS NULL)
    OR (status = 'completed' AND completed_at IS NOT NULL)
  )
);

-- Une seule séance en cours par utilisateur (empêche les démarrages en double)
CREATE UNIQUE INDEX IF NOT EXISTS workout_sessions_one_in_progress
  ON workout_sessions(user_id) WHERE status = 'in_progress';

CREATE INDEX IF NOT EXISTS workout_sessions_user_completed
  ON workout_sessions(user_id, completed_at DESC) WHERE status = 'completed';

-- ---------------------------------------------------------------------------
-- 2. Séries réellement saisies (effectuées ou ignorées)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS workout_session_sets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES workout_sessions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  exercise_position INTEGER NOT NULL CHECK (exercise_position >= 0),
  exercise_name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('strength', 'cardio')),
  set_number INTEGER NOT NULL CHECK (set_number >= 1),
  status TEXT NOT NULL CHECK (status IN ('done', 'skipped')),
  reps INTEGER CHECK (reps IS NULL OR reps > 0),
  weight NUMERIC(7, 2) CHECK (weight IS NULL OR weight >= 0),
  weight_unit TEXT CHECK (weight_unit IS NULL OR weight_unit IN ('kg', 'lbs')),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (session_id, exercise_position, set_number),
  -- Une série ignorée ne porte aucune performance
  CONSTRAINT workout_session_sets_skipped_empty CHECK (
    status = 'done'
    OR (reps IS NULL AND weight IS NULL AND weight_unit IS NULL AND duration_seconds IS NULL)
  ),
  -- Une série effectuée porte les champs de son type, jamais ceux de l'autre
  CONSTRAINT workout_session_sets_done_by_kind CHECK (
    status = 'skipped'
    OR (kind = 'strength' AND reps IS NOT NULL AND duration_seconds IS NULL
        AND (weight IS NULL OR weight_unit IS NOT NULL))
    OR (kind = 'cardio' AND duration_seconds IS NOT NULL
        AND reps IS NULL AND weight IS NULL AND weight_unit IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS workout_session_sets_session
  ON workout_session_sets(session_id);
CREATE INDEX IF NOT EXISTS workout_session_sets_user_exercise
  ON workout_session_sets(user_id, exercise_name);

-- ---------------------------------------------------------------------------
-- 3. Fin de séance : refus d'une séance vide, heure de fin et durée côté serveur
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION workout_sessions_before_complete()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status = 'completed' AND OLD.status = 'in_progress' THEN
    IF NOT EXISTS (
      SELECT 1 FROM workout_session_sets
      WHERE session_id = NEW.id AND status = 'done'
    ) THEN
      RAISE EXCEPTION 'Impossible de terminer une séance sans série effectuée'
        USING ERRCODE = 'check_violation';
    END IF;
    NEW.completed_at = NOW();
    NEW.duration_seconds = GREATEST(0, EXTRACT(EPOCH FROM (NOW() - NEW.started_at))::INTEGER);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS workout_sessions_before_complete_trigger ON workout_sessions;
CREATE TRIGGER workout_sessions_before_complete_trigger
  BEFORE UPDATE ON workout_sessions
  FOR EACH ROW
  EXECUTE FUNCTION workout_sessions_before_complete();

-- ---------------------------------------------------------------------------
-- 4. RLS : chaque utilisateur ne voit et ne modifie que ses propres séances.
--    Une séance terminée n'est plus modifiable (seule la suppression reste possible).
-- ---------------------------------------------------------------------------
ALTER TABLE workout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_session_sets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Sessions: select own" ON workout_sessions;
CREATE POLICY "Sessions: select own" ON workout_sessions
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Sessions: insert own in progress" ON workout_sessions;
CREATE POLICY "Sessions: insert own in progress" ON workout_sessions
  FOR INSERT WITH CHECK (user_id = auth.uid() AND status = 'in_progress');

DROP POLICY IF EXISTS "Sessions: update own in progress" ON workout_sessions;
CREATE POLICY "Sessions: update own in progress" ON workout_sessions
  FOR UPDATE USING (user_id = auth.uid() AND status = 'in_progress')
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Sessions: delete own" ON workout_sessions;
CREATE POLICY "Sessions: delete own" ON workout_sessions
  FOR DELETE USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Session sets: select own" ON workout_session_sets;
CREATE POLICY "Session sets: select own" ON workout_session_sets
  FOR SELECT USING (user_id = auth.uid());

-- Écriture uniquement dans une séance en cours appartenant à l'utilisateur
DROP POLICY IF EXISTS "Session sets: insert into own session in progress" ON workout_session_sets;
CREATE POLICY "Session sets: insert into own session in progress" ON workout_session_sets
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM workout_sessions s
      WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress'
    )
  );

DROP POLICY IF EXISTS "Session sets: update in own session in progress" ON workout_session_sets;
CREATE POLICY "Session sets: update in own session in progress" ON workout_session_sets
  FOR UPDATE USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM workout_sessions s
      WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress'
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM workout_sessions s
      WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress'
    )
  );

-- Les séries d'une séance terminée ne se suppriment qu'avec la séance (ON DELETE CASCADE)
DROP POLICY IF EXISTS "Session sets: delete in own session in progress" ON workout_session_sets;
CREATE POLICY "Session sets: delete in own session in progress" ON workout_session_sets
  FOR DELETE USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM workout_sessions s
      WHERE s.id = session_id AND s.user_id = auth.uid() AND s.status = 'in_progress'
    )
  );
