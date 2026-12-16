-- FitTrack — Phase 04.1 : vérifications RLS de user_profiles et weight_progress
-- Ce n'est PAS une migration. Partie 1 : lecture seule. Partie 2 : toute écriture est annulée (ROLLBACK).

-- ===========================================================================
-- Partie 1 — Inspection (lecture seule)
-- ===========================================================================

-- 1.a RLS active sur les deux tables (FORCE n'est pas requis : il ne concerne que le propriétaire de la table)
SELECT relname, relrowsecurity AS rls_active, relforcerowsecurity AS rls_forcee
FROM pg_class
WHERE oid IN ('public.user_profiles'::regclass, 'public.weight_progress'::regclass);

-- 1.b Politiques restantes : chaque ligne doit filtrer sur auth.uid() = user_id
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('user_profiles', 'weight_progress')
ORDER BY tablename, cmd, policyname;

-- 1.c Attendu après migration : 0 ligne (aucune politique ouverte à tout utilisateur connecté).
--     À lancer aussi sans le filtre tablename pour repérer le même défaut sur d'autres tables.
SELECT tablename, policyname, cmd, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
  AND tablename IN ('user_profiles', 'weight_progress')
  AND permissive = 'PERMISSIVE'
  AND (
    COALESCE(qual, '') ILIKE '%auth.role()%' OR COALESCE(with_check, '') ILIKE '%auth.role()%'
    OR qual = 'true' OR with_check = 'true'
    OR (cmd <> 'INSERT' AND COALESCE(qual, '') NOT ILIKE '%auth.uid()%')
    OR (cmd IN ('INSERT', 'UPDATE', 'ALL') AND with_check IS NOT NULL AND with_check NOT ILIKE '%auth.uid()%')
  );

-- 1.d Contrainte des objectifs : validée (true) = aucune ligne ne peut contenir get_fit
SELECT conname, convalidated, pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conname = 'user_profiles_fitness_goal_check';

-- 1.e Profils hors contrainte (attendu : 0 si la contrainte est validée)
SELECT fitness_goal, count(*)
FROM public.user_profiles
WHERE fitness_goal IS NOT NULL AND fitness_goal NOT IN ('lose_weight', 'gain_muscle', 'maintain', 'recomp')
GROUP BY fitness_goal;

-- ===========================================================================
-- Partie 2 — Simulation de l'utilisateur A dans PostgreSQL (rôle authenticated + JWT simulé)
-- Remplacer les deux UUID (comptes de test de préférence ; A et B doivent avoir un profil).
-- Rien n'est conservé : ROLLBACK final. Résultat attendu : « Success », sinon l'exception nomme le contrôle.
-- Avant la migration, le contrôle 2 doit échouer : c'est la preuve que le test détecte la faille.
-- ===========================================================================
BEGIN;

SELECT set_config('fittrack.user_a', '00000000-0000-0000-0000-00000000000a', true);  -- ← UUID de A
SELECT set_config('fittrack.user_b', '00000000-0000-0000-0000-00000000000b', true);  -- ← UUID de B
SELECT set_config('request.jwt.claims',
  json_build_object('sub', current_setting('fittrack.user_a'), 'role', 'authenticated')::text, true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE
  a UUID := current_setting('fittrack.user_a')::uuid;
  b UUID := current_setting('fittrack.user_b')::uuid;
  n INTEGER;
  w_id TEXT;
BEGIN
  IF auth.uid() IS DISTINCT FROM a THEN
    RAISE EXCEPTION 'Préparation : auth.uid() = % au lieu de A', auth.uid();
  END IF;

  -- 1. A lit son propre profil
  SELECT count(*) INTO n FROM public.user_profiles WHERE user_id = a;
  IF n <> 1 THEN RAISE EXCEPTION 'Contrôle 1 : A voit % profil(s) à lui (attendu 1)', n; END IF;

  -- 2. A ne lit pas le profil de B (ni aucun autre)
  SELECT count(*) INTO n FROM public.user_profiles WHERE user_id <> a;
  IF n <> 0 THEN RAISE EXCEPTION 'Contrôle 2 : A voit % profil(s) d''autres utilisateurs', n; END IF;

  -- 3. A ne modifie pas le profil de B (RLS filtre : 0 ligne, sans erreur)
  UPDATE public.user_profiles SET updated_at = updated_at WHERE user_id = b;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'Contrôle 3 : A a modifié % profil(s) de B', n; END IF;

  -- 3bis. A ne crée pas de profil au nom de B (WITH CHECK)
  BEGIN
    INSERT INTO public.user_profiles (user_id) VALUES (b);
    RAISE EXCEPTION 'Contrôle 3bis : A a pu créer un profil au nom de B';
  EXCEPTION
    -- La politique WITH CHECK est évaluée avant les contraintes : seul un refus RLS prouve le blocage
    WHEN insufficient_privilege THEN NULL;
    WHEN OTHERS THEN RAISE EXCEPTION 'Contrôle 3bis : insertion au nom de B non refusée par la RLS (%)', SQLERRM;
  END;

  -- 4. A ne supprime pas le profil de B
  DELETE FROM public.user_profiles WHERE user_id = b;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'Contrôle 4 : A a supprimé % profil(s) de B', n; END IF;

  -- 5. A modifie toujours son propre profil (comme la synchronisation du poids)
  UPDATE public.user_profiles SET updated_at = now() WHERE user_id = a;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Contrôle 5 : A n''a pas pu modifier son profil (% ligne)', n; END IF;

  -- 6. A enregistre puis supprime sa propre pesée (comme deleteWeightProgress avec .select('id'))
  INSERT INTO public.weight_progress (user_id, weight, notes, recorded_at)
  VALUES (a, 70.00, 'contrôle RLS — annulé', now())
  RETURNING id::text INTO w_id;
  SELECT count(*) INTO n FROM public.weight_progress WHERE id::text = w_id;
  IF n <> 1 THEN RAISE EXCEPTION 'Contrôle 6 : A ne relit pas sa pesée'; END IF;
  DELETE FROM public.weight_progress WHERE id::text = w_id AND user_id = a;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 1 THEN RAISE EXCEPTION 'Contrôle 6 : A n''a pas pu supprimer sa pesée'; END IF;

  -- 6bis. A ne voit ni ne supprime les pesées de B
  SELECT count(*) INTO n FROM public.weight_progress WHERE user_id = b;
  IF n <> 0 THEN RAISE EXCEPTION 'Contrôle 6bis : A voit % pesée(s) de B', n; END IF;
  DELETE FROM public.weight_progress WHERE user_id = b;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n <> 0 THEN RAISE EXCEPTION 'Contrôle 6bis : A a supprimé % pesée(s) de B', n; END IF;
END
$$;

ROLLBACK;
