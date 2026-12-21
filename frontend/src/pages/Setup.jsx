import ExtractionMethod from '../components/ExtractionMethod.jsx'
import React, { useState, useCallback } from 'react'
import { useDropzone } from 'react-dropzone'
import { useProject } from '../ProjectContext.jsx'
import { Card, SectionTitle, Button, PageHeader, Spinner, TextInput } from '../components/ui.jsx'
import { api } from '../api.js'

const CATEGORIES = ['Material', 'Safety', 'Labour', 'RFI', 'Weather', 'Equipment', 'Vendor']
const SEVERITIES = ['Low', 'Medium', 'High']

function ConfidenceBadge({ insight }) {
  if (!insight) return null
  return (
    <div title={insight.reason} style={{
      display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, cursor: 'help',
    }}>
      <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--accent)', letterSpacing: '0.5px', textTransform: 'uppercase' }}>{insight.origin === 'reviewed_source' ? 'Evidence' : 'AI'}</span>
      {insight.origin !== 'reviewed_source' && <span style={{ fontSize: 10, fontWeight: 500, color: 'var(--text-secondary)' }}>{insight.confidence}% confidence</span>}
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>· {insight.source}</span>
    </div>
  )
}

function FactorSlider({ label, value, onChange, min, max, suffix = '', insight }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <span style={{ fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{label}</span>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
          {value}<span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{suffix}</span>
        </span>
      </div>
      <input type="range" min={min} max={max} value={value}
        aria-label={label}
        onChange={e => onChange(Number(e.target.value))} style={{ width: '100%' }} />
      {insight && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6, lineHeight: 1.4 }}>
          {insight.reason}
        </div>
      )}
      <ConfidenceBadge insight={insight} />
    </div>
  )
}

function EventForm({ onAdd }) {
  const [date, setDate] = useState('')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('Material')
  const [severity, setSeverity] = useState('Medium')

  const labelStyle = { fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.6px', marginBottom: 4, display: 'block' }
  const inputStyle = {
    width: '100%', background: 'var(--surface)', border: '1px solid var(--border)',
    color: 'var(--text)', fontSize: 13, padding: '8px 10px', borderRadius: 'var(--radius-sm)',
    outline: 'none', fontFamily: 'inherit', marginBottom: 10,
  }

  function submit() {
    if (!title.trim()) return
    onAdd({ date: date || 'Undated', title, description, category, severity })
    setDate(''); setTitle(''); setDescription(''); setCategory('Material'); setSeverity('Medium')
  }

  return (
    <div style={{ background: 'var(--surface-2)', borderRadius: 'var(--radius)', padding: 16 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div>
          <label style={labelStyle}>Date</label>
          <input style={inputStyle} placeholder="e.g. 12 Jun 2025" value={date} onChange={e => setDate(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle}>Category</label>
          <select style={inputStyle} value={category} onChange={e => setCategory(e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      </div>
      <label style={labelStyle}>Event title</label>
      <input style={inputStyle} placeholder="e.g. Steel delivery delayed by 5 days" value={title} onChange={e => setTitle(e.target.value)} />
      <label style={labelStyle}>Description</label>
      <input style={inputStyle} placeholder="Short detail" value={description} onChange={e => setDescription(e.target.value)} />
      <label style={labelStyle}>Severity</label>
      <select style={{ ...inputStyle, marginBottom: 14 }} value={severity} onChange={e => setSeverity(e.target.value)}>
        {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
      </select>
      <Button onClick={submit} variant="ghost" style={{ width: '100%', justifyContent: 'center' }}>+ Add event</Button>
    </div>
  )
}

function FileExtractor({ onExtracted, onFactorsInferred }) {
  const { activeProject } = useProject()
  const [method, setMethod] = useState('hybrid')
  const [state, setState] = useState('idle')
  const [error, setError] = useState('')

  const onDrop = useCallback(async (accepted, rejected) => {
    if (rejected.length > 0) { setState('error'); setError('Unsupported file type'); return }
    const f = accepted[0]
    if (!activeProject) {
      setState('error'); setError('Choose or create a saved project in Workspace before uploading documents.')
      return
    }
    setState('analysing'); setError('')
    try {
      const analysis = await api.processDocument(f, method, activeProject?.id)
      if (analysis.extracted_events?.length) onExtracted(analysis.extracted_events)
      if (analysis.inferred_factors && Object.keys(analysis.inferred_factors).length > 0) {
        onFactorsInferred(analysis.inferred_factors, analysis.factor_insights)
      }
      setState('done')
    } catch (err) {
      setState('error'); setError(err.message)
    }
  }, [onExtracted, onFactorsInferred, method, activeProject?.id])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, multiple: false })

  return (
    <div>
    <ExtractionMethod method={method} setMethod={setMethod} busy={state === 'analysing'} />
    <div {...getRootProps()} style={{
      border: `1px dashed ${isDragActive ? 'var(--accent-border)' : 'var(--border-strong)'}`,
      borderRadius: 'var(--radius)',
      padding: '24px 20px', textAlign: 'center', cursor: 'pointer',
      background: isDragActive ? 'var(--accent-soft)' : 'var(--surface-2)',
      transition: 'background .15s, border-color .15s',
    }}>
      <input {...getInputProps()} />
      <div style={{ fontSize: 20, marginBottom: 8, color: 'var(--text-muted)' }}>
        {state === 'analysing' ? <Spinner size={20} /> : '⌘'}
      </div>
      <div style={{ fontSize: 13, color: 'var(--text)', fontWeight: 500 }}>
        {state === 'idle' && 'Drop a site report — sliders update automatically'}
        {state === 'analysing' && 'AI analysing…'}
        {state === 'done' && 'Sliders & events updated'}
        {state === 'error' && `Error: ${error}`}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>PDF · DOCX · XLSX · CSV · TXT</div>
    </div>
    </div>
  )
}

export default function Setup({ onComplete }) {
  const {
    projectName, setProjectName, factors, updateFactors, setFactorsIfDefault, factorInsights,
    events, addEvent, addEvents, removeEvent, recompute, loading,
    activeCompany, activeProject,
  } = useProject()

  const [inferring, setInferring] = useState(false)
  const [inferError, setInferError] = useState('')

  async function handleAnalyse() {
    await recompute(factors, events, projectName)
    onComplete()
  }

  async function inferFromDescription() {
    if (!projectName.trim()) return
    setInferring(true); setInferError('')
    try {
      const result = await api.inferFactors({ project_name: projectName, context_text: projectName })
      setFactorsIfDefault(result.factors, result.insights)
    } catch (err) {
      setInferError(err.message)
    } finally {
      setInferring(false)
    }
  }

  return (
    <div id="risk-assessment" className="risk-setup" style={{ padding: '24px', maxWidth: 1440, margin: '0 auto' }}>
      <PageHeader
        title="Project risk assessment"
        subtitle="Review the factors and supporting documents used to calculate PRI."
      />

      {(activeCompany || activeProject) && (
        <div style={{
          fontSize: 12, color: 'var(--text-muted)', marginBottom: 16,
          padding: '8px 12px', background: 'var(--surface-2)',
          border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)',
        }}>
          {activeCompany && <span>Workspace: <strong style={{ color: 'var(--text)' }}>{activeCompany.name}</strong></span>}
          {activeCompany && activeProject && <span> · </span>}
          {activeProject && <span>Project: <strong style={{ color: 'var(--text)' }}>{activeProject.name}</strong></span>}
        </div>
      )}

      <Card style={{ marginBottom: 16 }}>
        <SectionTitle>Project Name</SectionTitle>
        <TextInput
          aria-label="Project name"
          value={projectName}
          onChange={e => setProjectName(e.target.value)}
          placeholder="e.g. Skyline Metro Phase-I — describe the project for better AI inference"
          style={{ marginBottom: 12 }}
        />
        <Button onClick={inferFromDescription} disabled={inferring || !projectName.trim()} variant="ghost">
          {inferring ? <Spinner /> : 'Infer risk factors from description'}
        </Button>
        {inferError && <div style={{ fontSize: 11, color: 'var(--accent)', marginTop: 8 }}>{inferError}</div>}
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8 }}>
          Only fills sliders still at their default — won't overwrite values you've already set.
        </div>
      </Card>

      <div className="setup-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <Card>
          <SectionTitle>Risk Factor Inputs</SectionTitle>
          <FactorSlider label="Material delivery delay" value={factors.material_delay_days} min={0} max={20} suffix=" days"
            onChange={v => updateFactors({ material_delay_days: v })}
            insight={factorInsights.material_delay_days} />
          <FactorSlider label="RFIs pending approval" value={factors.rfis_pending} min={0} max={20}
            onChange={v => updateFactors({ rfis_pending: v })}
            insight={factorInsights.rfis_pending} />
          <FactorSlider label="Labour strength" value={factors.labour_strength_pct} min={40} max={120} suffix="%"
            onChange={v => updateFactors({ labour_strength_pct: v })}
            insight={factorInsights.labour_strength_pct} />
          <FactorSlider label="Weather disruption" value={factors.weather_disruption_days} min={0} max={10} suffix=" days"
            onChange={v => updateFactors({ weather_disruption_days: v })}
            insight={factorInsights.weather_disruption_days} />
          <FactorSlider label="Equipment downtime" value={factors.equipment_downtime_pct} min={0} max={100} suffix="%"
            onChange={v => updateFactors({ equipment_downtime_pct: v })}
            insight={factorInsights.equipment_downtime_pct} />
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 8 }}>
              Safety incident rate
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              {['Low', 'Medium', 'High'].map((label, i) => (
                <button key={label} onClick={() => updateFactors({ safety_incident_rate: i })}
                  style={{
                    flex: 1, padding: '8px', fontSize: 12, fontWeight: 500,
                    borderRadius: 'var(--radius-sm)', cursor: 'pointer',
                    border: `1px solid ${factors.safety_incident_rate === i ? 'var(--accent-border)' : 'var(--border)'}`,
                    background: factors.safety_incident_rate === i ? 'var(--accent-soft)' : 'var(--surface-2)',
                    color: factors.safety_incident_rate === i ? 'var(--accent)' : 'var(--text-secondary)',
                    fontFamily: 'inherit',
                  }}>{label}</button>
              ))}
            </div>
            <ConfidenceBadge insight={factorInsights.safety_incident_rate} />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input type="checkbox" checked={factors.vendor_payment_pending}
              onChange={e => updateFactors({ vendor_payment_pending: e.target.checked })}
              style={{ accentColor: 'var(--accent)' }} />
            Vendor payment currently pending
          </label>
          <ConfidenceBadge insight={factorInsights.vendor_payment_pending} />
        </Card>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Card>
            <SectionTitle>Auto-Extract From Document</SectionTitle>
            <FileExtractor onExtracted={addEvents} onFactorsInferred={setFactorsIfDefault} />
          </Card>
          <Card>
            <SectionTitle>Add Event Manually</SectionTitle>
            <EventForm onAdd={addEvent} />
          </Card>
        </div>
      </div>

      <Card style={{ marginBottom: 16 }}>
        <SectionTitle>Recorded Events ({events.length})</SectionTitle>
        {events.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No events yet — add manually or upload a document above.</div>
        ) : (
          <div>
            {events.map((e, i) => (
              <div key={i} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0',
                borderBottom: i < events.length - 1 ? '1px solid var(--border)' : 'none',
              }}>
                <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 80, fontVariantNumeric: 'tabular-nums' }}>{e.date}</span>
                <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-secondary)', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '2px 7px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{e.category}</span>
                <span style={{ fontSize: 13, color: 'var(--text)', flex: 1 }}>{e.title}</span>
                <button onClick={() => removeEvent(i)} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 13 }}>✕</button>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Button onClick={handleAnalyse} disabled={loading} variant="primary" style={{ width: '100%', padding: '14px', fontSize: 14 }}>
        {loading ? <><Spinner /> AI computing risk weights & PRI…</> : 'Run Predictive Risk Analysis →'}
      </Button>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', marginTop: 8 }}>
        AI will set initial formula weights based on your inputs — editable afterward in the formula bar above.
      </div>
    </div>
  )
}
