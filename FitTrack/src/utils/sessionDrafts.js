// Valeurs saisies mais pas encore validées d'une séance en cours, conservées sur l'appareil
// (localStorage survit à la fermeture de l'app mobile, contrairement à sessionStorage).
// Elles ne sont jamais envoyées à Supabase : seules les séries validées comptent comme performances.

const keyFor = (sessionId) => `fittrack_session_drafts:${sessionId}`
const defaultStorage = () => globalThis.localStorage

// { drafts: { 'position:setNumber': valeurs }, displayCount: { position: nombre de séries affichées } }
export function loadSessionDrafts(sessionId, storage = defaultStorage()) {
  try {
    const saved = JSON.parse(storage?.getItem(keyFor(sessionId)) ?? 'null')
    return { drafts: saved?.drafts ?? {}, displayCount: saved?.displayCount ?? {} }
  } catch {
    return { drafts: {}, displayCount: {} } // stockage indisponible ou contenu illisible
  }
}

export function saveSessionDrafts(sessionId, state, storage = defaultStorage()) {
  try {
    const empty = Object.keys(state.drafts).length === 0 && Object.keys(state.displayCount).length === 0
    if (empty) storage?.removeItem(keyFor(sessionId))
    else storage?.setItem(keyFor(sessionId), JSON.stringify(state))
  } catch {
    // stockage indisponible (navigation privée, quota) : brouillon simplement non conservé
  }
}

export function clearSessionDrafts(sessionId, storage = defaultStorage()) {
  try {
    storage?.removeItem(keyFor(sessionId))
  } catch {
    // rien à nettoyer
  }
}
