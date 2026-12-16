# FitTrack — Documentation fonctionnelle

Application mobile-first de suivi fitness & nutrition (React + Vite + Supabase).
Document généré à partir de l'analyse complète du code source (`src/`, `database/`, configuration).

---

## 1. Vue d'ensemble

| | |
|---|---|
| **Nom** | FitTrack — *Application Fitness Mobile* |
| **Type** | Web app mobile-first (PWA partielle), 100 % client + Supabase |
| **Langue UI** | Français |
| **Version affichée** | 2.1.0 (`Profile.jsx`) |
| **Déploiement** | Vercel (SPA rewrite `/(.*) → /index.html`, cache long sur `/assets`) |

### Stack technique

| Couche | Technologie |
|---|---|
| Framework | React 19 + Vite 7 |
| Routing | React Router DOM 7 |
| Backend / BDD / Auth | Supabase (`@supabase/supabase-js` 2.x) |
| Graphiques | Recharts 3 |
| Icônes | Phosphor Icons (`duotone` par défaut) + Lucide React |
| Dates | date-fns 4 (locale `fr`) |
| Styles | CSS custom (design tokens), Tailwind installé mais non utilisé |
| Qualité | ESLint 9 |

### Architecture

```
src/
├── main.jsx                 Point d'entrée : IconContext → AuthProvider → NutritionProvider
├── App.jsx                  MobileOnly → Router → gardes de routes
├── config/supabase.js       Client Supabase (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
├── context/                 AuthContext, NutritionContext (état global)
├── services/                8 services = toute la logique d'accès aux données
├── pages/                   9 écrans
└── components/              16 composants (modales, cartes, widgets)
```

### Routes

| Route | Écran | Protection |
|---|---|---|
| `/auth` | Connexion / Inscription | Publique (redirige vers `/` si déjà connecté) |
| `/onboarding` | Configuration du profil | Connecté uniquement |
| `/` | Accueil (dashboard) | Connecté + onboarding terminé |
| `/nutrition` | Suivi alimentaire | idem |
| `/exercise` | Programme d'entraînement | idem |
| `/recipes` | Bibliothèque de recettes | idem |
| `/profile` | Profil & progression | idem |
| `/settings` | Paramètres | idem |
| `/privacy` | Confidentialité & sécurité | idem |
| `*` | Redirection vers `/` | — |

Trois gardes distinctes : `ProtectedRoute` (session + `onboarding_completed`), `PublicRoute`, `OnboardingRoute`. Un spinner s'affiche pendant la vérification de session et de profil.

---

## 2. Authentification & compte

### Inscription
- Email + mot de passe + pseudo (stocké dans `user_metadata.full_name`).
- Validations client : champs requis, mot de passe ≥ 6 caractères, pseudo requis.
- Message de confirmation invitant à valider l'email.

### Connexion
- Email + mot de passe, avec bascule afficher/masquer le mot de passe (œil).
- Messages d'erreur traduits et contextualisés :
  - email non confirmé → « Veuillez confirmer votre email… »
  - identifiants invalides → « Email ou mot de passe incorrect. »
- Basculement Connexion ⇄ Inscription sur le même écran.

### Session
- Session restaurée au chargement (`getSession`) et suivie en temps réel (`onAuthStateChange`).
- Déconnexion depuis le profil.
- Changement de mot de passe depuis les Paramètres (validation longueur + confirmation, message de succès temporisé).

---

## 3. Onboarding (4 étapes)

Assistant obligatoire au premier lancement, avec barre de progression (`Étape X sur 4`, pourcentage) et boutons Retour / Continuer désactivés tant que l'étape est invalide.

| Étape | Contenu | Validations |
|---|---|---|
| **1 — Identité** | Prénom, Nom, Date de naissance, Genre (Homme / Femme / Autre) | 2–50 caractères pour les noms ; âge entre 13 et 120 ans |
| **2 — Mensurations** | Taille (cm), Poids actuel (kg), Poids cible (kg) | Taille 100–250 cm ; poids 20–300 kg ; cible 30–300 kg |
| **3 — Objectif** | Objectif fitness + niveau d'activité | Les deux requis |
| **4 — Récapitulatif** | Relecture avant enregistrement | — |

**Objectifs fitness proposés :** Perte de poids · Prise de masse · Maintien · Recomposition.
**Niveaux d'activité :** Sédentaire · Léger (1-3 j/sem) · Modéré (3-5 j/sem) · Actif (6-7 j/sem) · Très actif.

À la validation : `user_profiles` est créé/mis à jour (`upsert` sur `user_id`), `onboarding_completed = true`, et `full_name` est propagé dans les métadonnées Supabase.

---

## 4. Accueil — Dashboard (`/`)

- **Salutation personnalisée** : « Bonjour, {prénom} 👋 ».
- **Actions rapides** : « Ajouter un repas » → `/nutrition`, « Entraînement » → `/exercise`.
- **Indicateur de série (streak)** — voir §9.
- **Anneau de calories** : pourcentage de l'objectif atteint, calories restantes, bascule en « Objectif atteint 🎉 » une fois le but dépassé.
- **Bento de macronutriments** : trois anneaux (Protéines / Glucides / Lipides), valeur consommée sur objectif, une couleur dédiée par macro.
- **Notes personnelles** — voir §10.

---

## 5. Nutrition (`/nutrition`)

### Suivi journalier
- Chargement automatique des repas du jour (`meals` de la date courante). La date est celle du **fuseau de l'appareil** (`getLocalDateKey`, [dateUtils.js](src/utils/dateUtils.js)), plus la date UTC : un repas saisi après minuit tombe sur le bon jour.
- Si l'application reste ouverte au passage de minuit (ou revient au premier plan un autre jour), les repas du nouveau jour sont rechargés sans mélanger les deux journées.
- Anneau de calories + note contextuelle (« Plus que X kcal… » / « Objectif atteint ! »).
- Trois anneaux de macros avec valeurs consommées / objectifs.

### Quatre repas
Petit-déjeuner · Déjeuner · Dîner · Collations — chacun avec son bouton d'ajout et sa liste.

Chaque ligne d'aliment affiche : nom, calories recalculées selon la quantité, quantité + unité (« 150 g », « 1,5 unités »), marque, et trois badges macro (P / G / L). Une valeur impossible à calculer (aliment sans quantité de référence ou avec une macro manquante) s'affiche `?`, et un avertissement apparaît sur la carte du jour : elle n'est jamais comptée comme 0. Suppression avec indicateur de chargement inline. État vide explicite (« Aucun aliment ajouté »).

### Ajout d'aliment (`AddFoodModal`)
Modale en bottom-sheet avec deux onglets :

**Onglet Aliments**
- Recherche déclenchée à partir de 2 caractères, sur le nom *et* la marque (`ilike`), 20 résultats max.
- Sélection d'un aliment → écran de saisie de quantité : rappel de la référence (« 130 kcal pour 100 g »), quantité pré-remplie (portion de l'emballage si elle est dans la même unité, sinon la quantité de référence), **prévisualisation en direct des macros**, bouton « Ajouter 150 g ».
- **Quantités rapides et pas selon l'unité** : g → 25 / 50 / 100 / 150 / 200 (pas de 5) ; ml → 100 / 200 / 250 / 330 / 500 (pas de 5) ; unité → 0,5 / 1 / 2 / 3 (pas de 0,5).
- **Saisie validée** : décimales acceptées (virgule ou point) ; refus d'une quantité nulle, négative, non numérique, infinie ou supérieure à 100 000. La quantité saisie est celle enregistrée dans `meal_foods.quantity`, toujours dans l'unité de l'aliment.
- **Portions personnelles** : une portion (ex. « bol » = 40 g) multipliée par un nombre de portions donne une quantité copiée dans le repas ; modifier ou supprimer la portion ne change pas les repas passés.
- **Création d'un nouvel aliment** : nom, marque, catégorie (Fruits, Légumes, Protéines, Produits laitiers, Céréales, Snacks, Autre), quantité de référence (> 0), unité (g / ml / unité), calories, protéines, glucides, lipides — les quatre valeurs sont obligatoires (un champ vide n'est plus enregistré comme 0). L'aliment créé passe ensuite par l'écran de saisie de quantité au lieu d'être ajouté directement.
- **Open Food Facts** : les valeurs `*_100g` sont enregistrées pour 100 **ml** si le produit est vendu en ml, sinon pour 100 g. Un produit dont une macro manque n'est pas complété par 0 : le champ reste vide dans le formulaire de création.

**Onglet Recettes**
- Liste des recettes de l'utilisateur avec recherche par nom, ajout en un clic au repas sélectionné.

### Objectifs de macros (`EditMacrosModal`)
Édition des quatre objectifs quotidiens (calories, protéines, glucides, lipides). Persistés dans `user_profiles` (`daily_calorie_goal`, `daily_protein_goal`, `daily_carbs_goal`, `daily_fats_goal`) et rechargés à chaque session. Modifier une macro recalcule les calories en 4/4/9 ; modifier les calories répartit selon la répartition courante. Un objectif réglé à 0 est conservé au rechargement, et un échec de sauvegarde affiche un message ([nutritionGoals.js](src/utils/nutritionGoals.js)).
Valeurs par défaut : **2700 kcal · 120 g P · 400 g G · 70 g L**.

### Calcul nutritionnel
Les totaux agrègent **aliments + recettes** :
- aliment : `valeur de référence × quantité / quantité de référence`, dans la même unité ; aucune conversion g ↔ ml ↔ pièce ([nutritionMath.js](src/utils/nutritionMath.js)).
- recette : macros de tous les ingrédients, divisées par le nombre de portions, multipliées par les portions consommées (facteur appliqué une seule fois).
- Les calories de la source sont conservées (pas de recalcul 4/4/9 sur les aliments).
- **Aucun arrondi intermédiaire** : les totaux du jour additionnent les valeurs exactes ; l'arrondi n'a lieu qu'à l'affichage (calories à l'entier, macros à 0,1 dans les prévisualisations).

---

## 6. Recettes (`/recipes`)

- **Liste** : carte par recette avec nom, description, badges kcal/P/G/L pour une portion, nombre d'ingrédients et de portions. État vide avec CTA « Créer ma première recette ».
- **Création / édition (`CreateRecipeModal`)** — assistant en 2 étapes :
  1. Nom, description, nombre de portions.
  2. Recherche d'aliments (debounce 300 ms, exclusion des ingrédients déjà ajoutés), ajout, quantité modifiable par ingrédient (décimales acceptées, toutes vérifiées avant l'enregistrement), suppression, **prévisualisation des macros de la recette en temps réel**.
- **Détail (`RecipeDetailModal`)** : macros recalculées selon le nombre de portions choisi, puis ajout direct à un repas (Petit-déjeuner / Déjeuner / Dîner / Collation). Boutons Modifier et Supprimer.
- **Suppression** avec confirmation ; les ingrédients sont supprimés en cascade.
- Deux modes d'ajout au repas coexistent : en **entrée-recette** unique (`meal_recipes`, depuis la page Nutrition) ou en **éclatement des ingrédients** en aliments individuels (`addRecipeToMeal`, depuis le détail de recette). Dans les deux cas, le repas existant du même type et du même jour est réutilisé.
- L'éclatement garde les quantités décimales exactes (¼ de recette avec 1 œuf → 0,25 œuf ; avant, la quantité était arrondie à l'entier).
- ⚠️ Une entrée-recette est un **lien vivant** : modifier la recette change aussi les valeurs des repas passés qui la contiennent.

---

## 7. Entraînement (`/exercise`)

### Programmes
- Un seul **programme actif** à la fois : créer un nouveau programme désactive automatiquement les autres.
- Carte du programme actif avec compteurs : nombre de jours, nombre total d'exercices.
- État vide guidé si aucun programme.

### Jours d'entraînement
- Ajout d'un jour : jour de la semaine (Lundi → Dimanche) + nom libre (ex. « Pectoraux / Triceps »).
- Le **jour du jour** est marqué d'une ⭐.
- Modification (nom + jour) et suppression (avec confirmation, supprime les exercices associés).
- Chaque jour est **repliable/dépliable** via un chevron animé.

### Exercices
- Liste numérotée, chaque exercice **repliable** avec résumé compact :
  - musculation → « 3 séries · 50 kg »
  - cardio → « ❤️ 4 intervalles »
- Détail déplié : liste des séries (`Set n : X reps × Y kg`, ou durée `MM:SS` en cardio), puis trois actions — **Historique**, **Modifier**, **Supprimer**.

### Ajout d'exercice (`AddExerciseModal`)
- **Bibliothèque d'exercices** filtrable par groupe musculaire (Tous, Pectoraux, Dos, Jambes, Épaules, Biceps, Triceps, Abdominaux, Cardio) et par recherche texte, avec icône dédiée par groupe.
- **Création d'un exercice personnalisé** : nom, groupe musculaire, matériel, description.
- **Deux modes de saisie** :
  - **Musculation** — séries individuelles : répétitions + charge + unité, ajout/suppression de séries à la volée.
  - **Cardio** — intervalles en minutes + secondes (stockés en secondes, marqués par `weight_unit = 'sec'`).
- Champs complémentaires : temps de repos (défaut 60 s) et notes libres.
- Le programme est une **prévision** : ajouter ou modifier un exercice n'écrit rien dans l'historique.
- **Séances** — ⚠️ **nécessitent la migration [20261215_workout_sessions.sql](supabase/migrations/20261215_workout_sessions.sql), pas encore appliquée sur Supabase.** Tant qu'elle ne l'est pas, la page affiche « Le suivi des séances n’est pas encore configuré dans Supabase… » au lieu de ces fonctions. Une fois la migration appliquée :
  - « Démarrer la séance » depuis un jour copie une **photographie** des exercices prévus : modifier ou supprimer le programme ensuite ne change pas la séance.
  - Chaque série est **validée** (charge + unité et répétitions, ou durée en cardio) ou **ignorée** ; un exercice entier peut être passé. Les valeurs prévues sont proposées mais ne comptent pas tant que la série n'est pas validée.
  - Une seule séance en cours par utilisateur. Elle est retrouvée à l'ouverture de la page, même sans programme, par une bannière « Reprendre la séance » / « Abandonner ».
  - Les valeurs saisies mais pas encore validées sont gardées sur l'appareil (`localStorage`) et restaurées au rechargement, affichées comme brouillon. Elles ne comptent jamais comme performances et ne suivent pas sur un autre appareil.
  - « Terminer » exige au moins une série effectuée ; en cas d'erreur, la séance reste en cours. Seule une séance **terminée** alimente l'historique, les statistiques, les suggestions et le streak.
  - **Séance terminée** (liste « Séances terminées », `WorkoutSessionHistory`) : « Modifier » rouvre la séance dans la fenêtre de séance (`WorkoutSessionModal`, mode modification quand `status = 'completed'`) : chaque ✓ enregistre la série, on peut compléter une série prévue, ajouter une série, ajouter un exercice oublié hors programme, ou ignorer une série (elle ne compte plus). Pas de bouton terminer ni abandonner ; une séance garde au moins une série effectuée ; dates, durée et statut ne changent pas ; les valeurs non validées sont abandonnées à la fermeture. Pendant une séance en cours, la même fenêtre permet aussi d'ajouter un exercice hors programme. « Supprimer » efface la séance et ses séries après confirmation (`deleteCompletedSession`). La modification exige les migrations [20261216_workout_session_sets_edit_completed.sql](supabase/migrations/20261216_workout_session_sets_edit_completed.sql) et [20261217_workout_session_sets_edit_structure.sql](supabase/migrations/20261217_workout_session_sets_edit_structure.sql) — ⚠️ **non appliquées** ; la suppression fonctionne avec la migration d'origine. Supprimer une séance ne retire pas le jour du streak.

### Modification d'exercice (`EditExerciseModal`)
Édition des séries existantes, ajout de nouvelles, suppression (avec suivi des ids supprimés), puis **renumérotation automatique** des séries.

### Historique & progression (`ExerciseHistoryModal`)
- Basé sur les **séances terminées** (date, séries effectuées, charges, unités, durée). L'ancien historique `exercise_history` reste visible dans une section repliable marquée comme non vérifiée : il est conservé, mais exclu des statistiques et des suggestions.
- **Statistiques** : charge max, min, moyenne, et tendance (moyenne des 3 dernières séances vs les 3 précédentes).
- **Courbe d'évolution** des charges (Recharts, 20 derniers points).
- **Liste paginée** des séances (« voir plus »).
- **Suggestion intelligente de charge** (`suggestWeightIncrease`) — nécessite au moins 3 séances **terminées** distinctes, dans une même unité (kg ou lbs), cardio exclu. L'algorithme calcule un taux de réussite (séances à ≥ 3 séries et ≥ 10 reps) sur les 5 dernières séances, ainsi qu'une tendance de charge, puis recommande :

  | Taux de réussite | Tendance | Recommandation | Confiance |
  |---|---|---|---|
  | ≥ 80 % | ≥ −5 % | **+2,5 kg** | Haute |
  | ≥ 60 % | ≥ 0 % | **+1,25 kg** | Moyenne |
  | ≥ 40 % | — | **Maintenir** la charge | Basse |
  | < 40 % | — | **−2,5 kg** (technique) | Basse |

### Chronomètre flottant (`Stopwatch`)
Bouton flottant permanent sur la page Entraînement, dépliable en panneau : affichage `MM:SS.cc` (bascule en `HH:MM:SS` au-delà d'une heure), Démarrer / Pause / Réinitialiser, point pulsant et couleur d'accent quand il tourne, repli en pastille avec témoin d'activité.

### Bibliothèque par défaut
`initializeDefaultExercises` prépare 24 exercices prêts à l'emploi répartis sur 7 groupes musculaires (développé couché, tractions, squat, développé militaire, curl barre, dips, planche…).

---

## 8. Profil & progression (`/profile`)

- **En-tête** : initiales en avatar, nom complet, email, et trois stats — Taille (cm), Poids (kg), Objectif (kg).
- **Édition du profil** (modale) : prénom, nom, date de naissance, taille, poids actuel, objectif de poids, objectif fitness, niveau d'activité. Un poids modifié crée une nouvelle pesée ([profileService.js](src/services/profileService.js) `saveProfileEdits`).
- **Objectif fitness** : `lose_weight`, `gain_muscle`, `maintain`, `recomp` ([fitnessGoals.js](src/utils/fitnessGoals.js)), seules valeurs acceptées par la contrainte `user_profiles_fitness_goal_check`. Un ancien `get_fit` reste affiché (« Remise en forme ») mais n'est jamais converti : l'enregistrement est refusé avec un message tant que l'utilisateur n'a pas choisi un objectif valide, car PostgreSQL revérifie la contrainte sur la ligne entière à chaque modification.
- **Carte Premium** : « Passer à Premium » — **placeholder visuel, sans logique associée**.
- **Suivi du poids** :
  - Bouton « Ajouter » → modale de pesée (poids au dixième + note optionnelle).
  - **Graphique d'évolution** (`ProgressChart`, aire Recharts) avec ligne d'objectif, tooltip personnalisé (date complète + poids + objectif) et calcul de tendance (hausse / baisse).
  - **Sélecteur de période** : 7 jours · 30 jours · 3 mois.
  - **Historique paginé** : 3 entrées par défaut, « Voir tout » déplie une pagination à 5 par page, avec suppression unitaire de chaque pesée.
  - État vide illustré si aucune donnée.
- **Menu Paramètres** : Paramètres généraux → `/settings`, Notifications *(non branché)*, Confidentialité & Sécurité → `/privacy`, Aide & Support *(non branché)*.
- **Déconnexion** et mention de version en pied de page.

---

## 9. Série d'activité — Streak (`StreakIndicator`)

- **Compteur de jours consécutifs** avec message motivationnel évolutif :
  - 0 jour → « Commence ton streak aujourd'hui ! »
  - 1 jour → « Premier jour, continue ! »
  - < 7 jours → « Continue comme ça ! »
  - < 30 jours → « Incroyable régularité ! »
  - ≥ 30 jours → « Tu es une machine ! »
- **Mini-calendrier des 7 derniers jours** : case cochée pour chaque jour actif, jour courant entouré, animation en cascade.
- **Journalisation automatique** : un jour compte comme actif dès qu'il y a un entraînement (`has_workout`, déclenché quand une séance est **terminée** — ajouter un exercice à un programme ne compte plus) **ou** un repas enregistré (`has_logged_nutrition`). Un enregistrement par utilisateur et par date (`upsert` sur `user_id, activity_date`).
- L'upsert n'envoie que l'indicateur à passer à vrai : un entraînement puis un repas le même jour gardent **les deux** indicateurs (avant, le second écrasait le premier à `false`).
- Les jours sont calculés dans le **fuseau de l'appareil**, indépendamment des changements d'heure.
- Si aujourd'hui n'est pas encore actif, la série d'hier est conservée jusqu'à la fin de la journée ; un jour manquant l'interrompt. Historique analysé sur 365 jours max.

---

## 10. Notes personnelles (`PersonalNote`)

Bloc de note libre sur l'accueil, en lecture seule par défaut, passage en édition via « Modifier », zone de texte redimensionnable, sauvegarde avec indicateur, message de confirmation temporisé (2 s) et annulation possible. Une note unique par utilisateur (`upsert` sur `user_id`).

---

## 11. Paramètres (`/settings`)

| Section | Fonctionnalité | État |
|---|---|---|
| **Langue** | Choix Français 🇫🇷 / English 🇬🇧, persisté en `localStorage` | Stocké mais **aucune traduction appliquée** (pas d'i18n) |
| **Notifications** | 4 interrupteurs : rappels de repas, rappels d'exercices, alertes de streak, rappels de pesée — persistés en `localStorage` | Préférences stockées, **aucune notification réellement envoyée** |
| **Sécurité** | Changement de mot de passe (validation ≥ 6 caractères + confirmation) | Fonctionnel |
| **Maintenance** | Vider le cache `localStorage` (préserve langue et préférences de notification) | Fonctionnel |

Retour vers `/profile` et remontée automatique du scroll à l'ouverture.

---

## 12. Confidentialité & sécurité (`/privacy`)

- **Transparence** : liste des données collectées (profil, programmes, repas, poids, notes) et explication de leur usage.
- **Rassurance sécurité** : chiffrement des données, données privées.
- **Export des données** : génère et télécharge un fichier `fittrack-data-AAAA-MM-JJ.json` regroupant profil, programmes, repas, poids et notes.
- **Suppression du compte** : confirmation en deux temps, puis suppression en cascade des données et déconnexion.

---

## 13. Expérience transverse

### Mobile-only strict (`MobileOnly`)
L'application ne s'affiche **que sous 480 px de large**. Au-delà, un écran d'invitation à ouvrir l'app sur mobile remplace entièrement l'interface (avec suivi du redimensionnement en direct).

### Navigation
Barre de navigation basse persistante à 4 onglets : **Accueil · Nutrition · Exercice · Profil**, avec état actif mis en évidence. Conteneur centré, largeur max 480 px, zone de contenu scrollable avec inertie iOS.

### PWA
`manifest.json` (mode `standalone`, orientation portrait, thème `#0f172a`, icônes 192/512), métadonnées `apple-mobile-web-app-*`, `theme-color: #0D0D0D`, zoom désactivé.
⚠️ Pas de service worker : **pas de fonctionnement hors ligne**.

### Design system
Thème sombre néon avec accent chartreuse `#D4FF3F` sur fond `#0D0D0D`, police Inter (300→900). Tokens CSS complets : rayons, ombres, halos.
**Une couleur par métrique** pour séparer visuellement les blocs : streak (lime), calories (orange `#FF8A3D`), protéines (`#A8E01F`), glucides (cyan `#3DD9D6`), lipides (violet `#9B8CFF`).
Composants récurrents : cartes à halo (`glow-card`), anneaux de progression, badges macro, bottom-sheets, boutons segmentés, états vides en pointillés, spinners, animations d'apparition.

### Retours utilisateur
Spinners de chargement par écran, opacité réduite pendant les suppressions, confirmations avant les actions destructives, états vides toujours accompagnés d'un CTA.

---

## 14. Modèle de données (Supabase)

| Table | Rôle |
|---|---|
| `user_profiles` | Profil : identité, mensurations, objectifs, objectifs macro, `onboarding_completed` |
| `foods` | Base d'aliments (nom, marque, catégorie, portion, unité, macros) |
| `meals` | Repas d'une date (`meal_type`: breakfast / lunch / dinner / snack) |
| `meal_foods` | Aliments d'un repas + quantité |
| `meal_recipes` | Recettes d'un repas + portions |
| `recipes` | Recettes utilisateur (nom, description, portions) |
| `recipe_ingredients` | Ingrédients d'une recette + quantité |
| `workout_programs` | Programmes (`is_active`) |
| `program_days` | Jours d'un programme (`day_of_week`, nom) |
| `day_exercises` | Exercices d'un jour |
| `exercise_sets` | Séries individuelles (`set_number`, reps, poids, unité) |
| `exercises` | Bibliothèque d'exercices (nom, groupe musculaire, matériel) |
| `exercise_history` | Ancien historique (lecture seule, origine non vérifiable, exclu des stats) |
| `workout_sessions` | Séances (`in_progress` / `completed`, photographie `plan` du jour, durée) — ⚠️ migration [supabase/migrations/](supabase/migrations/) **non appliquée** |
| `workout_session_sets` | Séries réellement saisies (`done` / `skipped`, reps, charge + unité, ou durée cardio) — même migration, **non appliquée** |
| `weight_progress` | Pesées (`weight`, `notes`, `recorded_at`) |
| `user_activity` | Activité quotidienne pour le streak |
| `user_notes` | Note personnelle unique par utilisateur |

**Quantités** : `meal_foods.quantity`, `recipe_ingredients.quantity` et `food_portions.quantity` sont exprimées dans l'unité de l'aliment (`foods.serving_unit`), et les macros de `foods` valent pour `serving_size`. Seul `recipe_ingredients.quantity` est déclaré dans le dépôt (`NUMERIC`, [database/recipes.sql](database/recipes.sql)) ; `recipes.servings` y est `INTEGER` (l'interface ne propose que des entiers). Le type de `meal_foods.quantity`, `food_portions.quantity`, `meal_recipes.servings` et `foods.serving_size` **n'est pas versionné et reste à vérifier** sur Supabase : les quantités décimales (0,25 ; 1,5) supposent une colonne `numeric` ou `real`.

**Sécurité** : Row Level Security activée avec policies par utilisateur sur `recipes`, `recipe_ingredients` et `user_activity` (scripts dans [database/](database/)). Les scripts SQL des autres tables ne sont pas versionnés — le dossier `database/` est dans le `.gitignore`.

**RLS `user_profiles` (Phase 04.1)** : la politique `Allow all for authenticated users` (`FOR ALL`, `auth.role() = 'authenticated'`) est permissive ; combinée par OR aux politiques `auth.uid() = user_id`, elle donne à tout utilisateur connecté l'accès en lecture et écriture à tous les profils. La migration [20261216_user_profiles_drop_permissive_policy.sql](supabase/migrations/20261216_user_profiles_drop_permissive_policy.sql) la supprime, et elle seule, après avoir vérifié que des politiques propriétaire couvrent SELECT, INSERT, UPDATE et DELETE — ⚠️ **préparée, non appliquée**. Besoins réels du code sur `user_profiles` : SELECT (lecture du profil, retour des `upsert`/`update`), INSERT et UPDATE (`upsert` de l'onboarding, édition, objectifs macro, synchronisation du poids) ; aucun DELETE dans le code actuel. `weight_progress` : politiques SELECT/INSERT/UPDATE/DELETE limitées au propriétaire (certaines redondantes, conservées). `weight_progress.weight` et `user_profiles.current_weight` sont en `NUMERIC(5,2)`.

---

## 15. Points d'attention identifiés

Ces incohérences ont été relevées pendant l'analyse ; elles n'ont pas été corrigées.

1. **Noms de tables divergents.** Trois écrans interrogent des tables qui ne correspondent pas à celles utilisées par les services :
   - [Home.jsx:45](src/pages/Home.jsx#L45) lit `profiles.full_name` alors que le profil vit dans `user_profiles` (prénom/nom séparés) → le prénom retombe sur « utilisateur ».
   - [Privacy.jsx](src/pages/Privacy.jsx) (export et suppression) référence `profiles`, `weight_logs` et `personal_notes` au lieu de `user_profiles`, `weight_progress` et `user_notes` → export incomplet et suppression partielle.

2. **Bug de sauvegarde des notes.** [PersonalNote.jsx:39](src/components/PersonalNote.jsx#L39) appelle `saveUserNote(userId, editedNote)` alors que la signature du service est `saveUserNote(content)` ([noteService.js:20](src/services/noteService.js#L20)) : c'est **l'identifiant utilisateur qui est enregistré comme contenu de la note**, pas le texte saisi.

3. **Suppression de compte impossible côté client.** [Privacy.jsx:46](src/pages/Privacy.jsx#L46) appelle `supabase.auth.admin.deleteUser()`, une API réservée à la `service_role` : elle échouera avec la clé anonyme. Le compte d'authentification survit à la suppression des données.

4. **Fonctionnalités affichées mais non branchées** : bouton « Passer à Premium », entrées de menu « Notifications » et « Aide & Support », sélecteur de langue (aucune traduction), préférences de notification (aucun envoi).

5. **Code mort** : `BottomNav.jsx` (dupliqué dans `Layout.jsx`), `ProtectedRoute.jsx` (une version locale est redéfinie dans `App.jsx` et redirige vers `/login`, route inexistante), `AddDayModal.jsx` et `CreateProgramModal.jsx` (jamais importés ; `AddDayModal` importe même un `getDayName` absent du service).

6. **Doublon de providers** : `AuthProvider` est monté deux fois — dans [main.jsx](src/main.jsx) et de nouveau dans [App.jsx](src/App.jsx).

7. **Performance** : le chargement du programme d'entraînement fait un appel réseau par exercice pour récupérer ses séries ([Exercise.jsx:94](src/pages/Exercise.jsx#L94)), et la renumérotation des séries en fait un par série.

8. **Recherche d'aliments** : la requête `ilike` est construite par interpolation de la saisie utilisateur dans `.or(...)` ([foodService.js:18](src/services/foodService.js#L18)) — des caractères comme `,` ou `)` peuvent casser le filtre.

9. **README** : encore le template Vite par défaut, sans documentation du projet.

---

*Document généré le 8 septembre 2026 à partir du commit `2158806`.*
