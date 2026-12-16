// Faux client Supabase en mémoire pour les tests (aucun accès réseau ni base réelle).
// Couvre le sous-ensemble de l'API PostgREST utilisé par les services d'entraînement.

const UNIQUE_KEYS = {
  workout_session_sets: ['session_id', 'exercise_position', 'set_number']
}

const CHILDREN = {
  workout_session_sets: { parentTable: 'workout_sessions', foreignKey: 'session_id' }
}

const DEFAULTS = {
  workout_sessions: () => ({
    status: 'in_progress',
    started_at: new Date().toISOString(),
    completed_at: null,
    duration_seconds: null
  })
}

const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)))

export function createFakeSupabase() {
  const tables = {}
  const calls = []
  const failures = []
  let idSeq = 0

  const rowsOf = (table) => (tables[table] ??= [])

  // Échec ponctuel : la prochaine opération `op` sur `table` renvoie `error`
  // (ou le résultat de `error()` si c'est une fonction, pour simuler une écriture concurrente)
  const failNext = (table, op, error = { message: `${op} ${table} failed` }) => failures.push({ table, op, error })
  const takeFailure = (table, op) => {
    const i = failures.findIndex((f) => f.table === table && f.op === op)
    if (i < 0) return null
    const { error } = failures.splice(i, 1)[0]
    return typeof error === 'function' ? error() : error
  }

  // Émulation du trigger SQL workout_sessions_before_complete
  const beforeUpdate = (table, row, patch) => {
    if (table !== 'workout_sessions' || patch.status !== 'completed' || row.status !== 'in_progress') return null
    const hasDone = rowsOf('workout_session_sets').some((s) => s.session_id === row.id && s.status === 'done')
    if (!hasDone) return { code: '23514', message: 'Impossible de terminer une séance sans série effectuée' }
    const now = new Date()
    patch.completed_at = now.toISOString()
    patch.duration_seconds = Math.max(0, Math.round((now - new Date(row.started_at)) / 1000))
    return null
  }

  const withChildren = (table, row, columns) => {
    const out = clone(row)
    for (const [child, { parentTable, foreignKey }] of Object.entries(CHILDREN)) {
      if (parentTable === table && columns?.includes(`${child}(`)) {
        out[child] = clone(rowsOf(child).filter((c) => c[foreignKey] === row.id))
      }
    }
    return out
  }

  function from(table) {
    let op = 'select'
    let payload = null
    let options = {}
    let columns = null
    let single = null
    const orders = []
    let limit = Infinity
    const filters = []

    const q = {
      select(cols = '*') { columns = cols; return q },
      insert(p) { op = 'insert'; payload = p; return q },
      upsert(p, o = {}) { op = 'upsert'; payload = p; options = o; return q },
      update(p) { op = 'update'; payload = p; return q },
      delete() { op = 'delete'; return q },
      eq(col, val) { filters.push((r) => r[col] === val); return q },
      in(col, vals) { filters.push((r) => vals.includes(r[col])); return q },
      gte(col, val) { filters.push((r) => r[col] >= val); return q },
      lte(col, val) { filters.push((r) => r[col] <= val); return q },
      // Plusieurs .order() s'enchaînent : le premier est le critère principal
      order(col, { ascending = true } = {}) { orders.push({ col, ascending }); return q },
      limit(n) { limit = n; return q },
      single() { single = 'single'; return q },
      maybeSingle() { single = 'maybe'; return q },
      then(resolve, reject) { return Promise.resolve().then(execute).then(resolve, reject) }
    }

    const matches = (r) => filters.every((f) => f(r))

    function finish(rows) {
      let data = rows.map((r) => withChildren(table, r, columns))
      if (op === 'select') {
        data.sort((a, b) => {
          for (const { col, ascending } of orders) {
            const dir = ascending ? 1 : -1
            if (a[col] > b[col]) return dir
            if (a[col] < b[col]) return -dir
          }
          return 0
        })
        data = data.slice(0, limit)
      } else if (columns === null) {
        data = null
      }
      if (single && data) {
        if (data.length === 1) return { data: data[0], error: null }
        if (data.length === 0 && single === 'maybe') return { data: null, error: null }
        return { data: null, error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' } }
      }
      return { data, error: null }
    }

    function execute() {
      calls.push({ table, op, payload: clone(payload) })
      const failure = takeFailure(table, op)
      if (failure) return { data: null, error: failure }

      const table_ = rowsOf(table)
      if (op === 'select') return finish(table_.filter(matches))

      if (op === 'insert') {
        const inserted = [].concat(payload).map((r) => ({ id: `${table}-${++idSeq}`, ...(DEFAULTS[table]?.() ?? {}), ...clone(r) }))
        table_.push(...inserted)
        return finish(inserted)
      }

      if (op === 'upsert') {
        const keys = options.onConflict?.split(',') ?? UNIQUE_KEYS[table] ?? ['id']
        const affected = [].concat(payload).map((r) => {
          const existing = table_.find((e) => keys.every((k) => e[k] === r[k]))
          if (existing) return Object.assign(existing, clone(r))
          const created = { id: `${table}-${++idSeq}`, ...(DEFAULTS[table]?.() ?? {}), ...clone(r) }
          table_.push(created)
          return created
        })
        return finish(affected)
      }

      if (op === 'update') {
        const targets = table_.filter(matches)
        for (const row of targets) {
          const patch = clone(payload)
          const error = beforeUpdate(table, row, patch)
          if (error) return { data: null, error }
          Object.assign(row, patch)
        }
        return finish(targets)
      }

      if (op === 'delete') {
        const removed = table_.filter(matches)
        tables[table] = table_.filter((r) => !removed.includes(r))
        // ON DELETE CASCADE
        for (const [child, { parentTable, foreignKey }] of Object.entries(CHILDREN)) {
          if (parentTable === table) {
            const ids = removed.map((r) => r.id)
            tables[child] = rowsOf(child).filter((c) => !ids.includes(c[foreignKey]))
          }
        }
        return finish(removed)
      }

      throw new Error(`Opération non simulée : ${op}`)
    }

    return q
  }

  return {
    client: {
      from,
      auth: { getUser: async () => ({ data: { user: { id: 'user-1' } }, error: null }) }
    },
    tables,
    rowsOf,
    calls,
    failNext,
    reset() {
      for (const k of Object.keys(tables)) delete tables[k]
      calls.length = 0
      failures.length = 0
      idSeq = 0
    }
  }
}
