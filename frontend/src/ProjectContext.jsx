import React, { createContext, useContext, useState, useCallback, useMemo, useEffect, useRef } from 'react'
import { api } from './api.js'

const DEFAULT_FACTORS = {
  material_delay_days: 0,
  safety_incident_rate: 0,
  labour_strength_pct: 100,
  rfis_pending: 0,
  weather_disruption_days: 0,
  equipment_downtime_pct: 0,
  vendor_payment_pending: false,
}

const DEFAULT_WEIGHTS = {
  material: 20, safety: 20, labour: 15, rfi: 15, weather: 10, equipment: 10, vendor: 10,
}

const ProjectContext = createContext(null)

export function ProjectProvider({ children }) {
  // Persistence identity
  const [activeCompany, setActiveCompany] = useState(null)
  const [activeProject, setActiveProject] = useState(null)  // full DB row when loaded from sidebar

  // In-session working state
  const [projectName, setProjectName] = useState('')
  const [factors, setFactors] = useState(DEFAULT_FACTORS)
  const [factorInsights, setFactorInsightsState] = useState({})
  const [events, setEvents] = useState([])
  const [weights, setWeights] = useState(null)
  const [weightsSource, setWeightsSource] = useState('default')
  const [computed, setComputed] = useState(null)

  // UI status
  const [loading, setLoading] = useState(false)
  const [weightsLoading, setWeightsLoading] = useState(false)
  const [hasData, setHasData] = useState(false)
  const [calculationError, setCalculationError] = useState('')
  const calculationSequence = useRef(0)

  // ── Persistence helpers ────────────────────────────────────────────────────
  const persistCurrent = useCallback(async (projectId, extraSnapshot = {}) => {
    if (!projectId) return
    try {
      const payload = {
        project_id: projectId,
        name: projectName || undefined,
        factors,
        weights: weights || null,
        weights_source: weightsSource,
        factor_insights: factorInsights,
        events,
        pri: computed?.pri ?? null,
        risk_label: computed?.risk_label ?? null,
        risk_color: computed?.risk_color ?? null,
        ...extraSnapshot,
      }
      await api.saveProject(projectId, payload)
    } catch (err) {
      console.error('persistCurrent failed', err)
      throw err
    }
  }, [projectName, factors, weights, weightsSource, factorInsights, events, computed])

  const loadProjectFromDB = useCallback((dbProject) => {
    setActiveProject(dbProject)
    setProjectName(dbProject.name || '')
    setFactors({ ...DEFAULT_FACTORS, ...dbProject.factors })
    setFactorInsightsState(dbProject.factor_insights || {})
    setEvents(dbProject.events || [])
    setWeights(dbProject.weights && Object.keys(dbProject.weights).length ? dbProject.weights : null)
    setWeightsSource(dbProject.weights_source || 'default')

    if (dbProject.pri != null) {
      // Populate a minimal computed snapshot so downstream pages render without a re-fetch
      setComputed({
        project_name: dbProject.name,
        pri: dbProject.pri,
        risk_label: dbProject.risk_label,
        risk_color: dbProject.risk_color,
        weights: dbProject.weights || DEFAULT_WEIGHTS,
        factor_breakdown: {},
        risk_bars: { schedule: 0, cost: 0, safety: 0, quality: 0, contract: 0 },
        impact: { delay_days_low: 0, delay_days_high: 0, cost_cr: 0, probability_pct: 0 },
        decision_reasons: [],
        recommendations: [],
        events: dbProject.events || [],
      })
      setHasData(true)
    } else {
      setComputed(null)
      setHasData(false)
    }
  }, [])

  // ── AI compute ─────────────────────────────────────────────────────────────
  const recompute = useCallback(async (nextFactors = factors, nextEvents = events, nextName = projectName) => {
    setLoading(true)
    try {
      const res = await api.computeProject({
        project_name: nextName || 'Untitled Project',
        factors: nextFactors,
        events: nextEvents,
        use_ai_weights: true,
      })
      setComputed(res)
      setWeights(res.weights)
      setWeightsSource(res.weightsSource)
      setHasData(true)

      if (activeProject) {
        await persistCurrent(activeProject.id, {
          factors: nextFactors, events: nextEvents, name: nextName,
          weights: res.weights,
          weights_source: res.weightsSource,
          pri: res.pri,
          risk_label: res.risk_label,
          risk_color: res.risk_color,
        })
      }
      return res
    } finally {
      setLoading(false)
    }
  }, [factors, events, projectName, activeProject, persistCurrent])

  const updateWeights = useCallback((patch) => {
    setWeights(prev => ({ ...(prev || DEFAULT_WEIGHTS), ...patch }))
    setWeightsSource('manual')
  }, [])

  useEffect(() => {
    if (!hasData) return
    const sequence = ++calculationSequence.current
    const timer = setTimeout(async () => {
      try {
        const result = await api.computeProject({
          project_name: projectName, factors, events,
          weights: weights || DEFAULT_WEIGHTS, use_ai_weights: false,
        })
        if (sequence !== calculationSequence.current) return
        setComputed(result)
        setCalculationError('')
        if (activeProject) {
          await persistCurrent(activeProject.id, {
            factors, events, weights: result.weights, weights_source: weightsSource,
            pri: result.pri, risk_label: result.risk_label, risk_color: result.risk_color,
          })
        }
      } catch (err) { if (sequence === calculationSequence.current) setCalculationError(err.message) }
    }, 250)
    return () => { clearTimeout(timer); calculationSequence.current += 1 }
  }, [factors, factorInsights, events, weights, weightsSource, hasData, projectName, activeProject?.id])

  const regenerateAIWeights = useCallback(async () => {
    setWeightsLoading(true)
    try {
      const res = await api.computeProject({
        project_name: projectName || 'Untitled Project',
        factors, events, use_ai_weights: true,
      })
      setComputed(res)
      setWeights(res.weights)
      setWeightsSource(res.weightsSource)
      if (activeProject) {
        await persistCurrent(activeProject.id, {
          weights: res.weights, weights_source: res.weightsSource,
          pri: res.pri, risk_label: res.risk_label, risk_color: res.risk_color,
        })
      }
      return res
    } finally {
      setWeightsLoading(false)
    }
  }, [factors, events, projectName, activeProject, persistCurrent])

  const updateFactors = useCallback((patch) => {
    setFactors(prev => ({ ...prev, ...patch }))
    setFactorInsightsState(prev => {
      const next = { ...prev }
      Object.keys(patch).forEach(key => { delete next[key] })
      return next
    })
  }, [])

  const attachFactorEvidence = useCallback((key, reference, filename, actor) => {
    setFactorInsightsState(previous => ({
      ...previous, [key]: {
        value: factors[key], origin: 'reviewed_source', source: filename, confidence: 0,
        reason: reference.excerpt, source_reference: reference, linked_by: actor,
      },
    }))
  }, [factors])

  const setFactorsIfDefault = useCallback((aiFactors, insights = null) => {
    setFactors(prev => {
      const next = { ...prev }
      const appliedKeys = []

      const maybeApply = (key, defaultVal) => {
        if (prev[key] === defaultVal && aiFactors[key] !== undefined) {
          next[key] = aiFactors[key]
          appliedKeys.push(key)
        }
      }
      maybeApply('material_delay_days', 0)
      maybeApply('rfis_pending', 0)
      maybeApply('labour_strength_pct', 100)
      maybeApply('weather_disruption_days', 0)
      maybeApply('equipment_downtime_pct', 0)
      maybeApply('safety_incident_rate', 0)
      maybeApply('vendor_payment_pending', false)

      if (insights && appliedKeys.length > 0) {
        setFactorInsightsState(prevInsights => {
          const nextInsights = { ...prevInsights }
          appliedKeys.forEach(k => {
            if (insights[k]) nextInsights[k] = insights[k]
          })
          return nextInsights
        })
      }

      return next
    })
  }, [])

  const addEvent = useCallback((event) => setEvents(prev => [...prev, event]), [])
  const addEvents = useCallback((newEvents) => setEvents(prev => [...prev, ...newEvents]), [])
  const removeEvent = useCallback((index) => setEvents(prev => prev.filter((_, i) => i !== index)), [])

  const resetProject = useCallback(() => {
    setActiveProject(null)
    setProjectName('')
    setFactors(DEFAULT_FACTORS)
    setFactorInsightsState({})
    setEvents([])
    setWeights(null)
    setWeightsSource('default')
    setComputed(null)
    setHasData(false)
  }, [])

  const value = useMemo(() => ({
    // Persistence identity
    activeCompany, setActiveCompany,
    activeProject, setActiveProject,
    loadProjectFromDB,
    persistCurrent,

    // Working state
    projectName, setProjectName, attachFactorEvidence,
    factors, setFactors, updateFactors, setFactorsIfDefault, factorInsights,
    events, setEvents, addEvent, addEvents, removeEvent,
    weights, weightsSource, updateWeights, regenerateAIWeights, weightsLoading,
    computed, loading, hasData, calculationError,
    recompute, resetProject,
  }), [
    activeCompany, activeProject, loadProjectFromDB, persistCurrent,
    projectName, factors, factorInsights, events, weights, weightsSource, weightsLoading, attachFactorEvidence,
    computed, loading, hasData, calculationError,
    recompute, resetProject, updateFactors, setFactorsIfDefault, addEvent, addEvents, removeEvent,
    updateWeights, regenerateAIWeights,
  ])

  return <ProjectContext.Provider value={value}>{children}</ProjectContext.Provider>
}

export function useProject() {
  const ctx = useContext(ProjectContext)
  if (!ctx) throw new Error('useProject must be used within ProjectProvider')
  return ctx
}

export { DEFAULT_FACTORS, DEFAULT_WEIGHTS }
