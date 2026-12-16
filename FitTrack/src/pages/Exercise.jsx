import { useState, useEffect } from "react";
import { Plus, Trash, PencilSimple, Calendar, TrendUp, ChartBar, CaretRight, CaretUp, CaretDown, Play } from '@phosphor-icons/react';
import { supabase } from "../config/supabase";
import {
  getActiveProgram,
  createProgram,
  updateProgram,
  deleteProgram,
  getProgramDays,
  addDay,
  addExercise,
  deleteExercise,
  deleteDay,
  updateDay,
  getAllExercises,
  getExerciseSets,
  updateExerciseSets,
  sortDayExercises,
  reorderDayExercises
} from "../services/exerciceService";
import { getInProgressSession, startSession, abandonSession, getSessionErrorMessage } from "../services/workoutSessionService";
import { clearSessionDrafts } from "../utils/sessionDrafts";
import AddExerciseModal from "../components/AddExerciseModal";
import EditExerciseModal from "../components/EditExerciseModal";
import ExerciseHistoryModal from "../components/ExerciseHistoryModal";
import Stopwatch from "../components/Stopwatch";
import WorkoutSessionModal from "../components/WorkoutSessionModal";
import WorkoutSessionHistory from "../components/WorkoutSessionHistory";
import ActiveSessionBanner from "../components/ActiveSessionBanner";

const DAYS = [
  "Lundi",
  "Mardi",
  "Mercredi",
  "Jeudi",
  "Vendredi",
  "Samedi",
  "Dimanche",
];

function Training() {
  const [program, setProgram] = useState(null);
  const [days, setDays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [deletingExercise, setDeletingExercise] = useState(null);

  // Modals
  const [showNewProgram, setShowNewProgram] = useState(false);
  const [showNewDay, setShowNewDay] = useState(false);
  const [showNewExercise, setShowNewExercise] = useState(false);
  const [selectedDayId, setSelectedDayId] = useState(null);
  const [userId, setUserId] = useState(null);

  // États pour l'historique
  const [showHistory, setShowHistory] = useState(false);
  const [selectedExerciseForHistory, setSelectedExerciseForHistory] = useState(null);
  const [expandedDay, setExpandedDay] = useState(null);
  const [expandedExercise, setExpandedExercise] = useState(null);

  // États pour le modal d'édition
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingExercise, setEditingExercise] = useState(null);
  // Forms
  const [programName, setProgramName] = useState("");
  const [dayName, setDayName] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState(() => (new Date().getDay() + 6) % 7);
  const [exerciseName, setExerciseName] = useState("");
  const [sets, setSets] = useState(3);
  const [reps, setReps] = useState("10-12");

  const [editingDay, setEditingDay] = useState(null);
  const [editDayName, setEditDayName] = useState("");
  const [editDayOfWeek, setEditDayOfWeek] = useState(1);
  const [deletingDay, setDeletingDay] = useState(null);
  const [editingProgram, setEditingProgram] = useState(false);
  const [editProgramName, setEditProgramName] = useState("");
  const [deletingProgram, setDeletingProgram] = useState(false);

  // Séance réellement effectuée (distincte du programme prévu)
  const [activeSession, setActiveSession] = useState(null);
  const [showSession, setShowSession] = useState(false);
  const [startingDayId, setStartingDayId] = useState(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);
  const [sessionLoadError, setSessionLoadError] = useState(null);
  const [abandoningSession, setAbandoningSession] = useState(false);
  const [editedSession, setEditedSession] = useState(null); // séance terminée rouverte pour modification

  useEffect(() => {
    loadUser();
  }, []);

  useEffect(() => {
    if (userId) {
      loadData();
    }
  }, [userId]);

  async function loadUser() {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      setUserId(user.id);
    } else {
      setLoading(false);
    }
  }

  async function loadData() {
    setLoading(true);
    // Séance interrompue (rechargement, fermeture de l'app), cherchée indépendamment du programme
    getInProgressSession(userId)
      .then((session) => {
        setActiveSession(session);
        setSessionLoadError(null);
      })
      .catch((error) => {
        console.error('Erreur chargement séance en cours:', error);
        setSessionLoadError(error);
      });
    const prog = await getActiveProgram(userId);
    setProgram(prog);
    if (prog) {
      const programDays = await getProgramDays(prog.id);

      // Charger les sets pour chaque exercice
      for (const day of programDays) {
        day.exercises = sortDayExercises(day.exercises);
        if (day.exercises && day.exercises.length > 0) {
          for (const exercise of day.exercises) {
            const sets = await getExerciseSets(exercise.id);
            exercise.sets = sets;
          }
        }
      }

      setDays(programDays);
    }
    setLoading(false);
  }

  async function handleCreateProgram(e) {
    e.preventDefault();
    await createProgram(userId, programName);
    setProgramName("");
    setShowNewProgram(false);
    loadData();
  }

  async function handleUpdateProgram(e) {
    e.preventDefault();
    try {
      await updateProgram(program.id, editProgramName);
      setEditingProgram(false);
      loadData();
    } catch (error) {
      console.error('Erreur lors de la modification du programme:', error);
      alert('Erreur lors de la modification du programme');
    }
  }

  async function handleDeleteProgram() {
    if (!confirm(`Supprimer le programme "${program.name}" et tous ses jours et exercices ?`)) return;
    setDeletingProgram(true);
    try {
      await deleteProgram(program.id);
      await loadData();
    } catch (error) {
      console.error('Erreur lors de la suppression du programme:', error);
      alert('Erreur lors de la suppression du programme');
    }
    setDeletingProgram(false);
  }

  async function handleAddDay(e) {
    e.preventDefault();
    await addDay(program.id, dayOfWeek, dayName);
    setDayName("");
    setDayOfWeek(1);
    setShowNewDay(false);
    loadData();
  }

  async function handleAddExercise(exerciseId, setsArray) {
    // Récupérer le nom de l'exercice depuis la bibliothèque
    const exercises = await getAllExercises(userId);
    const exercise = exercises.find(ex => ex.id === exerciseId);

    if (exercise) {
      // Ajouter l'exercice au programme : c'est une prévision, rien n'est écrit dans l'historique
      await addExercise(selectedDayId, exercise.name, setsArray);

      setShowNewExercise(false);
      setSelectedDayId(null);
      loadData();
    }
  }

  async function handleStartSession(day) {
    setStartingDayId(day.id);
    try {
      const { session, resumed } = await startSession(userId, program, day);
      if (resumed && session.program_day_id !== String(day.id)) {
        alert(`Une séance est déjà en cours (${session.plan?.day_name || 'autre jour'}) : termine-la ou abandonne-la avant d'en démarrer une autre.`);
      }
      setActiveSession(session);
      setShowSession(true);
    } catch (error) {
      console.error('Erreur démarrage séance:', error);
      alert(getSessionErrorMessage(error));
    } finally {
      setStartingDayId(null);
    }
  }

  async function handleAbandonActiveSession() {
    if (!confirm('Abandonner la séance en cours ? Les séries saisies seront supprimées et rien ne sera ajouté à l’historique.')) return;
    setAbandoningSession(true);
    try {
      await abandonSession(activeSession.id);
      clearSessionDrafts(activeSession.id);
      setActiveSession(null);
    } catch (error) {
      console.error('Erreur abandon séance:', error);
      alert(getSessionErrorMessage(error));
    } finally {
      setAbandoningSession(false);
    }
  }

  async function handleUpdateExercise(exerciseId, sets, deletedSetIds) {
    try {
      await updateExerciseSets(exerciseId, sets, deletedSetIds);
      setShowEditModal(false);
      setEditingExercise(null);
      loadData();
    } catch (error) {
      console.error('Erreur lors de la modification:', error);
      alert('Erreur lors de la modification de l\'exercice');
    }
  }

  async function handleDeleteExercise(exerciseId) {
    if (confirm("Supprimer cet exercice ?")) {
      setDeletingExercise(exerciseId);
      await deleteExercise(exerciseId);
      await loadData();
      setDeletingExercise(null);
    }
  }

  async function handleUpdateDay(e) {
    e.preventDefault();
    await updateDay(editingDay.id, editDayName, editDayOfWeek);
    setEditingDay(null);
    setEditDayName("");
    setEditDayOfWeek(1);
    loadData();
  }

  // Déplace un exercice d'un cran (direction -1 = monter, +1 = descendre)
  async function handleMoveExercise(dayId, index, direction) {
    const day = days.find(d => d.id === dayId);
    const target = index + direction;
    if (!day || target < 0 || target >= day.exercises.length) return;

    const previousDays = days;
    const exercises = [...day.exercises];
    [exercises[index], exercises[target]] = [exercises[target], exercises[index]];
    setDays(days.map(d => (d.id === dayId ? { ...d, exercises } : d)));

    try {
      await reorderDayExercises(exercises.map(e => e.id));
    } catch (error) {
      console.error("Erreur lors du changement d'ordre:", error);
      setDays(previousDays);
      alert("Impossible d'enregistrer le nouvel ordre");
    }
  }

  async function handleDeleteDay(dayId) {
    if (confirm("Supprimer ce jour et tous ses exercices ?")) {
      setDeletingDay(dayId);
      await deleteDay(dayId);
      await loadData();
      setDeletingDay(null);
    }
  }

  function openEditDay(day) {
    setEditingDay(day);
    setEditDayName(day.name);
    setEditDayOfWeek(day.day_of_week);
  }

  // Retourne le jour de la semaine (0 = Lundi, 6 = Dimanche)
  const getTodayDayOfWeek = () => {
    const day = new Date().getDay();
    // Convertir de 0=Dimanche à 0=Lundi
    return day === 0 ? 6 : day - 1;
  };

  const getTotalExercises = () => {
    return days.reduce((total, day) => total + (day.exercises?.length || 0), 0);
  };

  const DaySection = ({ day }) => {
    const hasExercises = day.exercises && day.exercises.length > 0;
    const isToday = day.day_of_week === getTodayDayOfWeek();

    return (
      <div
        className="section"
        style={{
          opacity: deletingDay === day.id ? 0.5 : 1,
          transition: "opacity 0.3s ease",
        }}
      >
        <div className="section-header">
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {/* Bouton chevron pour dérouler/cacher */}
            <button
              onClick={() => setExpandedDay(expandedDay === day.id ? null : day.id)}
              style={{
                background: "var(--accent-ghost)",
                border: "1px solid var(--accent-line)",
                color: "var(--accent)",
                cursor: "pointer",
                width: "26px",
                height: "26px",
                flexShrink: 0,
                padding: 0,
                borderRadius: "50%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                transition: "transform 0.2s ease",
                transform: expandedDay === day.id ? "rotate(90deg)" : "rotate(0deg)",
              }}
              title={expandedDay === day.id ? "Cacher les exercices" : "Afficher les exercices"}
            >
              <CaretRight weight="bold" size={14} />
            </button>

            <h2 className="section-title">
              {isToday && <span style={{ marginRight: "8px" }}>⭐</span>}
              {DAYS[day.day_of_week]} - {day.name}
            </h2>
          </div>

          <div style={{ display: "flex", gap: "8px" }}>
            {/* Bouton Modifier */}
            <button
              onClick={() => openEditDay(day)}
              disabled={deletingDay === day.id}
              className="icon-btn icon-btn-ghost"
              title="Modifier le jour"
            >
              <PencilSimple size={18} />
            </button>

            {/* Bouton Supprimer */}
            <button
              onClick={() => handleDeleteDay(day.id)}
              disabled={deletingDay === day.id}
              className="icon-btn icon-btn-ghost is-danger"
              title="Supprimer le jour"
            >
              {deletingDay === day.id ? (
                <div
                  style={{
                    width: "18px",
                    height: "18px",
                    border: "2px solid currentColor",
                    borderTopColor: "transparent",
                    borderRadius: "50%",
                    animation: "spin 0.6s linear infinite",
                  }}
                />
              ) : (
                <Trash size={18} />
              )}
            </button>

            {/* Bouton Ajouter exercice */}
            <button
              onClick={() => {
                setSelectedDayId(day.id);
                setShowNewExercise(true);
              }}
              disabled={deletingDay === day.id}
              className="icon-btn icon-btn-ghost is-accent"
              title="Ajouter un exercice"
            >
              <Plus weight="bold" size={20} />
            </button>
          </div>
        </div>

        {/* Exercices - Affichés seulement si le jour est déplié */}
        {expandedDay === day.id && (
          <>
            {hasExercises && (
              <button
                className="btn"
                onClick={() => handleStartSession(day)}
                disabled={startingDayId === day.id}
                style={{ width: "100%", marginBottom: "12px" }}
              >
                <Play weight="fill" size={18} />
                {activeSession?.program_day_id === String(day.id) ? "Reprendre la séance" : "Démarrer la séance"}
              </button>
            )}
            {hasExercises ? (
              <div className="card">
                <div className="card-body" style={{ padding: "0" }}>
                  {day.exercises.map((exercise, index) => {
                    const isExpanded = expandedExercise === exercise.id
                    const sets = Array.isArray(exercise.sets) ? exercise.sets : []
                    const isCardio = sets.length > 0 && sets[0]?.weight_unit === 'sec'

                    // Résumé compact
                    const summary = isCardio
                      ? `❤️ ${sets.length} intervalle${sets.length > 1 ? 's' : ''}`
                      : sets.length > 0
                        ? `${sets.length} série${sets.length > 1 ? 's' : ''}${sets[0]?.weight ? ` · ${parseFloat(sets[0].weight) % 1 === 0 ? parseFloat(sets[0].weight) : parseFloat(sets[0].weight).toFixed(2)} ${sets[0].weight_unit}` : ''}`
                        : 'Aucune série'

                    const formatDuration = (secs) => {
                      const m = Math.floor(secs / 60)
                      const s = secs % 60
                      return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`
                    }

                    return (
                      <div
                        key={exercise.id}
                        style={{
                          position: "relative",
                          transition: "opacity 0.2s ease",
                          opacity: deletingExercise === exercise.id ? 0.5 : 1,
                          borderBottom: index < day.exercises.length - 1 ? "1px solid var(--border-light)" : "none",
                        }}
                      >
                        {/* Ligne de titre — cliquable */}
                        <div
                          onClick={() => setExpandedExercise(isExpanded ? null : exercise.id)}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "12px",
                            padding: "10px 20px 10px 8px",
                            cursor: "pointer",
                            userSelect: "none",
                          }}
                        >
                          {/* Flèches d'ordre */}
                          <div
                            onClick={(e) => e.stopPropagation()}
                            style={{ display: "flex", flexDirection: "column", flexShrink: 0, marginRight: "-6px" }}
                          >
                            {[
                              { dir: -1, disabled: index === 0, label: "Monter" },
                              { dir: 1, disabled: index === day.exercises.length - 1, label: "Descendre" },
                            ].map(({ dir, disabled, label }) => (
                              <button
                                key={dir}
                                type="button"
                                onClick={() => handleMoveExercise(day.id, index, dir)}
                                disabled={disabled}
                                aria-label={`${label} ${exercise.exercise_name}`}
                                style={{
                                  display: "flex", padding: "3px 6px", border: "none", background: "none",
                                  color: "var(--text-secondary)", cursor: disabled ? "default" : "pointer",
                                  opacity: disabled ? 0.2 : 1,
                                }}
                              >
                                {dir < 0 ? <CaretUp weight="bold" size={16} /> : <CaretDown weight="bold" size={16} />}
                              </button>
                            ))}
                          </div>

                          {/* Numéro */}
                          <div style={{
                            width: "28px",
                            height: "28px",
                            borderRadius: "8px",
                            background: "var(--primary)",
                            color: "var(--ink)",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: "13px",
                            fontWeight: "700",
                            flexShrink: 0,
                          }}>
                            {index + 1}
                          </div>

                          {/* Nom + résumé */}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{
                              fontSize: "15px",
                              fontWeight: "700",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}>
                              {exercise.exercise_name}
                            </div>
                            <div style={{
                              fontSize: "12px",
                              color: isCardio ? "#FF6B35" : "var(--text-secondary)",
                              fontWeight: "600",
                              marginTop: "2px",
                            }}>
                              {summary}
                            </div>
                          </div>

                          {/* Chevron */}
                          <CaretRight weight="bold"
                            size={18}
                            color="var(--text-secondary)"
                            style={{
                              flexShrink: 0,
                              transition: "transform 0.2s ease",
                              transform: isExpanded ? "rotate(90deg)" : "rotate(0deg)",
                            }}
                          />
                        </div>

                        {/* Contenu déroulé */}
                        {isExpanded && (
                          <div style={{
                            padding: "0 20px 16px 60px",
                            animation: "fadeInUp 0.15s ease-out",
                          }}>
                            {/* Sets */}
                            {sets.length > 0 ? (
                              <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "14px" }}>
                                {sets.map((set, setIndex) => {
                                  const sc = set.weight_unit === 'sec'
                                  return (
                                    <div key={set.id} style={{
                                      fontSize: "13px",
                                      color: "var(--text-secondary)",
                                      display: "flex",
                                      alignItems: "center",
                                      gap: "8px",
                                    }}>
                                      <span style={{ fontWeight: "600", color: "var(--text-primary)", minWidth: "54px" }}>
                                        {sc ? `❤️ ${setIndex+1}:` : `Set ${set.set_number}:`}
                                      </span>
                                      {sc ? (
                                        <span style={{ fontWeight: "700", color: "#FF6B35" }}>{formatDuration(set.reps)}</span>
                                      ) : (
                                        <>
                                          <span style={{ fontWeight: "600" }}>{set.reps} reps</span>
                                          {set.weight && (
                                            <>
                                              <span style={{ opacity: 0.5 }}>×</span>
                                              <span style={{ color: "var(--primary)", fontWeight: "700" }}>
                                                {parseFloat(set.weight) % 1 === 0 ? parseFloat(set.weight) : parseFloat(set.weight).toFixed(2)} {set.weight_unit}
                                              </span>
                                            </>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  )
                                })}
                              </div>
                            ) : (
                              <div style={{ fontSize: "13px", color: "var(--text-secondary)", fontStyle: "italic", marginBottom: "14px" }}>
                                Aucune série enregistrée
                              </div>
                            )}

                            {/* Actions */}
                            <div style={{ display: 'flex', gap: '8px' }}>
                              {/* Historique */}
                              <button
                                onClick={(e) => { e.stopPropagation(); setSelectedExerciseForHistory(exercise.exercise_name); setShowHistory(true); }}
                                className="row-action is-accent"
                                title="Voir l'historique"
                              >
                                <ChartBar size={15} /> Historique
                              </button>

                              {/* Modifier */}
                              <button
                                onClick={(e) => { e.stopPropagation(); setEditingExercise(exercise); setShowEditModal(true); }}
                                className="row-action"
                                title="Modifier"
                              >
                                <PencilSimple size={15} /> Modifier
                              </button>

                              {/* Supprimer */}
                              <button
                                onClick={(e) => { e.stopPropagation(); handleDeleteExercise(exercise.id); }}
                                disabled={deletingExercise === exercise.id}
                                className="row-action is-danger"
                                style={{ opacity: deletingExercise === exercise.id ? 0.5 : 1 }}
                                title="Supprimer"
                              >
                                {deletingExercise === exercise.id
                                  ? <div style={{ width: "15px", height: "15px", border: "2px solid currentColor", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.6s linear infinite" }} />
                                  : <Trash size={15} />
                                }
                                Supprimer
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: "32px",
                  textAlign: "center",
                  color: "var(--text-secondary)",
                  fontSize: "14px",
                  fontWeight: "600",
                  background: "var(--surface)",
                  borderRadius: "16px",
                  border: "2px dashed var(--border-light)",
                }}
              >
                Aucun exercice ajouté
              </div>
            )}
          </>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="page">
        <div
          style={{
            textAlign: "center",
            padding: "40px",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "48px",
              height: "48px",
              border: "4px solid var(--border-light)",
              borderTopColor: "var(--primary)",
              borderRadius: "50%",
              animation: "spin 0.8s linear infinite",
            }}
          />
          <div style={{ color: "var(--text-secondary)", fontWeight: "600" }}>
            Chargement...
          </div>
        </div>
      </div>
    );
  }

  // Séance en cours et historique : indépendants du programme (il peut avoir été supprimé)
  const sessionBanner = (
    <ActiveSessionBanner
      session={showSession ? null : activeSession}
      error={sessionLoadError}
      busy={abandoningSession}
      onResume={() => setShowSession(true)}
      onAbandon={handleAbandonActiveSession}
    />
  );

  const sessionModal = activeSession && showSession && (
    <WorkoutSessionModal
      session={activeSession}
      onSessionChange={setActiveSession}
      onClose={() => setShowSession(false)}
      onCompleted={() => {
        setActiveSession(null);
        setShowSession(false);
        setHistoryRefreshKey((k) => k + 1);
      }}
      onAbandoned={() => {
        setActiveSession(null);
        setShowSession(false);
      }}
    />
  );

  const sessionEditModal = editedSession && (
    <WorkoutSessionModal
      session={editedSession}
      onSessionChange={setEditedSession}
      onClose={() => {
        setEditedSession(null);
        setHistoryRefreshKey((k) => k + 1);
      }}
    />
  );

  if (!program) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Entraînements</h1>
          <p className="subtitle">Créez votre programme personnalisé</p>
        </div>

        <div className="page-content">
          {sessionBanner}
          <div
            style={{
              textAlign: "center",
              padding: "60px 20px",
              background: "var(--surface)",
              borderRadius: "20px",
              border: "2px dashed var(--border-light)",
            }}
          >
            <div style={{ fontSize: "60px", marginBottom: "20px" }}>💪</div>
            <h2
              style={{
                marginBottom: "12px",
                fontSize: "24px",
                fontWeight: "800",
                color: "var(--text-primary)",
              }}
            >
              Aucun programme actif
            </h2>
            <p
              style={{
                color: "var(--text-secondary)",
                marginBottom: "32px",
                fontWeight: "600",
              }}
            >
              Commencez par créer votre premier programme d'entraînement
            </p>
            <button className="btn" onClick={() => setShowNewProgram(true)}>
              <Plus weight="bold" size={20} />
              Créer un programme
            </button>
          </div>
          <WorkoutSessionHistory userId={userId} refreshKey={historyRefreshKey} onEdit={setEditedSession} />
        </div>

        {/* Modal Nouveau Programme */}
        {showNewProgram && (
          <div
            className="modal-overlay"
            onClick={() => setShowNewProgram(false)}
          >
            <div className="modal" onClick={(e) => e.stopPropagation()}>
              <h2 style={{ marginBottom: "20px" }}>Nouveau programme</h2>
              <form onSubmit={handleCreateProgram}>
                <input
                  type="text"
                  placeholder="Nom du programme (ex: Split 5 jours)"
                  value={programName}
                  onChange={(e) => setProgramName(e.target.value)}
                  required
                  autoFocus
                  style={{ marginBottom: "20px" }}
                />
                <div style={{ display: "flex", gap: "12px" }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setShowNewProgram(false)}
                    style={{ flex: 1 }}
                  >
                    Annuler
                  </button>
                  <button type="submit" className="btn" style={{ flex: 1 }}>
                    Créer
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {sessionModal}
        {sessionEditModal}
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Entraînements</h1>
        <p className="subtitle">Suivez votre programme d'entraînement</p>
      </div>

      <div className="page-content">
        {/* Hero Card - Programme actif */}
        <div className="hero-card glow-card glow-accent">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div className="label">Programme actif</div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button
                onClick={() => {
                  setEditProgramName(program.name);
                  setEditingProgram(true);
                }}
                disabled={deletingProgram}
                className="icon-btn icon-btn-ghost"
                title="Modifier le programme"
              >
                <PencilSimple size={18} />
              </button>
              <button
                onClick={handleDeleteProgram}
                disabled={deletingProgram}
                className="icon-btn icon-btn-ghost is-danger"
                title="Supprimer le programme"
              >
                <Trash size={18} />
              </button>
            </div>
          </div>
          <div
            className="value"
            style={{ fontSize: "32px", marginBottom: "8px" }}
          >
            {program.name}
          </div>
          <div
            style={{
              display: "flex",
              gap: "24px",
              marginTop: "20px",
              paddingTop: "18px",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div>
              <div
                style={{
                  fontSize: "24px",
                  fontWeight: "800",
                  marginBottom: "4px",
                }}
              >
                {days.length}
              </div>
              <div
                style={{ fontSize: "12px", color: "var(--text-tertiary)", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.6px" }}
              >
                Jours
              </div>
            </div>
            <div>
              <div
                style={{
                  fontSize: "24px",
                  fontWeight: "800",
                  marginBottom: "4px",
                }}
              >
                {getTotalExercises()}
              </div>
              <div
                style={{ fontSize: "12px", color: "var(--text-tertiary)", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.6px" }}
              >
                Exercices
              </div>
            </div>
          </div>
        </div>

        {/* Séance en cours (réduite) */}
        {sessionBanner}

        {/* Bouton Ajouter un jour */}
        <div className="section">
          <button
            className="btn btn-outline"
            onClick={() => setShowNewDay(true)}
            style={{ width: "100%" }}
          >
            <Plus weight="bold" size={20} />
            Ajouter un jour d'entraînement
          </button>
        </div>

        {/* Liste des jours */}
        {days.length > 0 ? (
          days.map((day) => <DaySection key={day.id} day={day} />)
        ) : (
          <div
            style={{
              padding: "60px 20px",
              textAlign: "center",
              color: "var(--text-secondary)",
              fontSize: "14px",
              fontWeight: "600",
              background: "var(--surface)",
              borderRadius: "16px",
              border: "2px dashed var(--border-light)",
            }}
          >
            <div style={{ fontSize: "48px", marginBottom: "16px" }}>📅</div>
            <div
              style={{
                fontSize: "16px",
                marginBottom: "8px",
                color: "var(--text-primary)",
              }}
            >
              Aucun jour d'entraînement
            </div>
            Ajoutez votre premier jour pour commencer
          </div>
        )}

        <WorkoutSessionHistory userId={userId} refreshKey={historyRefreshKey} onEdit={setEditedSession} />
      </div>

      {/* Séance en cours */}
      {sessionModal}
      {sessionEditModal}

      {/* Modal Nouveau Jour */}
      {showNewDay && (
        <div className="modal-overlay" onClick={() => setShowNewDay(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginBottom: "20px" }}>Nouveau jour</h2>
            <form onSubmit={handleAddDay}>
              <div style={{ marginBottom: "16px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "8px",
                    fontWeight: "600",
                    color: "var(--text-primary)",
                    fontSize: "14px",
                  }}
                >
                  Jour de la semaine
                </label>
                <select
                  value={dayOfWeek}
                  onChange={(e) => setDayOfWeek(Number(e.target.value))}
                  style={{ marginBottom: "16px" }}
                >
                  {DAYS.map((day, index) => (
                    <option key={index} value={index}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: "20px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "8px",
                    fontWeight: "600",
                    color: "var(--text-primary)",
                    fontSize: "14px",
                  }}
                >
                  Nom du jour
                </label>
                <input
                  type="text"
                  placeholder="ex: Pectoraux / Triceps"
                  value={dayName}
                  onChange={(e) => setDayName(e.target.value)}
                  required
                />
              </div>

              <div style={{ display: "flex", gap: "12px" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowNewDay(false)}
                  style={{ flex: 1 }}
                >
                  Annuler
                </button>
                <button type="submit" className="btn" style={{ flex: 1 }}>
                  Ajouter
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Modifier Programme */}
      {editingProgram && (
        <div className="modal-overlay" onClick={() => setEditingProgram(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginBottom: "20px" }}>Modifier le programme</h2>
            <form onSubmit={handleUpdateProgram}>
              <input
                type="text"
                placeholder="Nom du programme"
                value={editProgramName}
                onChange={(e) => setEditProgramName(e.target.value)}
                required
                autoFocus
                style={{ marginBottom: "20px" }}
              />
              <div style={{ display: "flex", gap: "12px" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setEditingProgram(false)}
                  style={{ flex: 1 }}
                >
                  Annuler
                </button>
                <button type="submit" className="btn" style={{ flex: 1 }}>
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Modifier Jour */}
      {editingDay && (
        <div className="modal-overlay" onClick={() => setEditingDay(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginBottom: "20px" }}>Modifier le jour</h2>
            <form onSubmit={handleUpdateDay}>
              <div style={{ marginBottom: "16px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "8px",
                    fontWeight: "600",
                    color: "var(--text-primary)",
                    fontSize: "14px",
                  }}
                >
                  Jour de la semaine
                </label>
                <select
                  value={editDayOfWeek}
                  onChange={(e) => setEditDayOfWeek(Number(e.target.value))}
                  style={{ marginBottom: "16px" }}
                >
                  {DAYS.map((day, index) => (
                    <option key={index} value={index}>
                      {day}
                    </option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: "20px" }}>
                <label
                  style={{
                    display: "block",
                    marginBottom: "8px",
                    fontWeight: "600",
                    color: "var(--text-primary)",
                    fontSize: "14px",
                  }}
                >
                  Nom du jour
                </label>
                <input
                  type="text"
                  placeholder="ex: Pectoraux / Triceps"
                  value={editDayName}
                  onChange={(e) => setEditDayName(e.target.value)}
                  required
                  autoFocus
                />
              </div>

              <div style={{ display: "flex", gap: "12px" }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setEditingDay(null)}
                  style={{ flex: 1 }}
                >
                  Annuler
                </button>
                <button type="submit" className="btn" style={{ flex: 1 }}>
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal d'ajout d'exercice */}
      <AddExerciseModal
        isOpen={showNewExercise}
        onClose={() => {
          setShowNewExercise(false);
          setSelectedDayId(null);
        }}
        onAddExercise={handleAddExercise}
        userId={userId}
      />

      {/* Modal d'édition d'exercice */}
      <EditExerciseModal
        isOpen={showEditModal}
        onClose={() => {
          setShowEditModal(false);
          setEditingExercise(null);
        }}
        exercise={editingExercise}
        onSave={handleUpdateExercise}
      />

      {/* Modal d'historique */}
      <ExerciseHistoryModal
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        userId={userId}
        exerciseName={selectedExerciseForHistory}
      />

      {/* Chronomètre flottant */}
      <Stopwatch />
    </div>
  );
}

export default Training;
