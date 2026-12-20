const BASE = '/api'

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...options.headers },
    ...options,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail || `HTTP ${res.status}`)
  }
  const data = await res.json()
  if (res.headers.has('X-Weights-Source')) data.weightsSource = res.headers.get('X-Weights-Source')
  return data
}

export const api = {
  health: () => request('/health'),

  // ── Persistence ─────────────────────────────────────────────────────────────
  listCompanies: () => request('/companies'),
  createCompany: (payload) => request('/companies', { method: 'POST', body: JSON.stringify(payload) }),
  listProjects: (companyId) => request(`/companies/${companyId}/projects`),
  createProject: (payload) => request('/projects', { method: 'POST', body: JSON.stringify(payload) }),
  getProject: (projectId) => request(`/projects/${projectId}`),
  saveProject: (projectId, payload) => request(`/projects/${projectId}/save`, { method: 'POST', body: JSON.stringify(payload) }),
  deleteProject: (projectId) => request(`/projects/${projectId}`, { method: 'DELETE' }),
  logDocument: (projectId, filename, size_kb, summary) =>
    fetch(`${BASE}/projects/${projectId}/documents?filename=${encodeURIComponent(filename)}&size_kb=${size_kb}&summary=${encodeURIComponent(summary || '')}`, { method: 'POST' })
      .then(r => r.ok ? r.json() : Promise.reject(new Error('log document failed'))),

  // ── AI / compute ────────────────────────────────────────────────────────────
  computeProject: (payload) =>
    request('/project/compute', { method: 'POST', body: JSON.stringify(payload) }),

  inferFactors: (payload) =>
    request('/factors/infer', { method: 'POST', body: JSON.stringify(payload) }),

  analyseSimulation: (payload) =>
    request('/simulation/analyse', { method: 'POST', body: JSON.stringify(payload) }),

  uploadDocument: async (file) => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${BASE}/document/upload`, { method: 'POST', body: form })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }))
      throw new Error(err.detail || `HTTP ${res.status}`)
    }
    return res.json()
  },

  processDocument: async (file, method = 'hybrid', projectId = null) => {
    const form = new FormData()
    form.append('method', method)
    if (projectId) form.append('project_id', projectId)
    form.append('file', file)
    const res = await fetch(`${BASE}/document/process`, { method: 'POST', body: form })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: res.statusText }))
      throw new Error(err.detail || `HTTP ${res.status}`)
    }
    return res.json()
  },

  analyseDocument: (payload) =>
    request('/document/analyse', { method: 'POST', body: JSON.stringify(payload) }),

  timelineForeaction: (payload) =>
    request('/timeline/foreaction', { method: 'POST', body: JSON.stringify(payload) }),
}
