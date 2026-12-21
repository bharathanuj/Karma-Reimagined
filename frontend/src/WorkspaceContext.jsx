import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useProject } from './ProjectContext.jsx'

const Context = createContext(null)

export async function workspaceRequest(projectId, path = '', options = {}) {
  const response = await fetch('/api/projects/' + projectId + '/workspace' + path, options)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail || response.statusText))
  return body
}

export function WorkspaceProvider({ children }) {
  const { activeProject } = useProject()
  const projectId = activeProject?.id
  const [state, setState] = useState(null)
  const [jobs, setJobs] = useState([])
  const [actor, setActor] = useState(() => sessionStorage.getItem('karma-actor') || '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [selectedActivity, setSelectedActivity] = useState('')
  const generation = useRef(0)

  const reload = useCallback(async () => {
    if (!projectId) return
    const current = generation.current
    try {
      const [next, nextJobs] = await Promise.all([
        workspaceRequest(projectId), workspaceRequest(projectId, '/jobs'),
      ])
      if (generation.current === current) {
        setState(previous => previous?.projectId === projectId && previous.revision > next.revision ? previous : { ...next, projectId })
        setJobs(nextJobs)
      }
    } catch (err) { if (generation.current === current) setError(err.message) }
  }, [projectId])

  useEffect(() => {
    generation.current += 1
    setState(null)
    setJobs([])
    setSelectedActivity('')
    setError('')
    reload()
    const timer = setInterval(reload, 5000)
    return () => { generation.current += 1; clearInterval(timer) }
  }, [reload])

  async function command(action, payload) {
    if (!actor.trim()) throw new Error('Enter the name of the person recording this action.')
    const current = generation.current
    const next = await workspaceRequest(projectId, '/commands', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: state.revision, actor, action, payload }),
    })
    if (current === generation.current) setState({ ...next, projectId })
    return next
  }

  async function run(action) {
    setBusy(true)
    setError('')
    try { return await action() }
    catch (err) { setError(err.message); return null }
    finally { setBusy(false) }
  }

  const setPerson = value => {
    setActor(value)
    sessionStorage.setItem('karma-actor', value)
  }
  return <Context.Provider value={{ projectId, state: state?.projectId === projectId ? state : null, jobs, actor, setActor: setPerson, error,
    setError, busy, run, command, reload, selectedActivity, setSelectedActivity }}>{children}</Context.Provider>
}

export function useWorkspace() { return useContext(Context) }
