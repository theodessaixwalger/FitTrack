-- FitTrack — Phase 04.1 : suppression de la politique RLS trop permissive sur user_profiles
--
-- Faille : « Allow all for authenticated users » (FOR ALL, USING/WITH CHECK auth.role() = 'authenticated')
-- est PERMISSIVE. Les politiques permissives d'une même commande se combinent par OR : tout
-- utilisateur connecté peut donc lire, modifier, créer et supprimer le profil de n'importe qui,
-- quelles que soient les politiques « auth.uid() = user_id » présentes à côté.
--
-- Portée : supprime UNIQUEMENT cette politique. Ne touche ni aux autres politiques de user_profiles,
-- ni à weight_progress, ni aux contraintes, ni aux données ; n'active pas FORCE ROW LEVEL SECURITY.
-- À exécuter une seule fois dans l'éditeur SQL de Supabase, après validation.

BEGIN;

-- Garde-fou : on ne retire la politique large que si des politiques propriétaire couvrent déjà
-- SELECT, INSERT, UPDATE et DELETE. Sinon la migration échoue et rien n'est modifié.
DO $$
DECLARE
  missing TEXT;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.user_profiles'::regclass) THEN
    RAISE EXCEPTION 'RLS désactivée sur public.user_profiles : migration annulée';
  END IF;

  SELECT string_agg(c.cmd, ', ') INTO missing
  FROM (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS c(cmd)
  WHERE NOT EXISTS (
    SELECT 1
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND p.tablename = 'user_profiles'
      AND p.policyname <> 'Allow all for authenticated users'
      AND p.permissive = 'PERMISSIVE'
      AND p.cmd IN (c.cmd, 'ALL')
      -- INSERT n'a qu'un WITH CHECK ; les autres commandes filtrent par USING
      AND COALESCE(CASE WHEN c.cmd = 'INSERT' THEN p.with_check ELSE p.qual END, '') ILIKE '%auth.uid()%'
      AND COALESCE(CASE WHEN c.cmd = 'INSERT' THEN p.with_check ELSE p.qual END, '') ILIKE '%user_id%'
  );

  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Aucune politique propriétaire (auth.uid() = user_id) pour : %. Migration annulée.', missing;
  END IF;
END
$$;

DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.user_profiles;

COMMIT;

-- ---------------------------------------------------------------------------
-- Retour arrière (NE PAS exécuter sauf nécessité : rouvre la faille décrite ci-dessus)
-- ---------------------------------------------------------------------------
-- CREATE POLICY "Allow all for authenticated users" ON public.user_profiles
--   AS PERMISSIVE FOR ALL TO public
--   USING (auth.role() = 'authenticated')
--   WITH CHECK (auth.role() = 'authenticated');
