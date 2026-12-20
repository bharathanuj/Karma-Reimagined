import React, { useCallback, useState } from 'react'
import { useDropzone } from 'react-dropzone'
import { useProject } from '../ProjectContext.jsx'
import { Card, SectionTitle, Button, AIResponseBox, Badge, PageHeader, Spinner } from '../components/ui.jsx'
import { api } from '../api.js'

const SEVERITY_COLOR = { High: 'var(--red)', Medium: 'var(--orange)', Low: 'var(--yellow)' }

const FACTOR_LABELS = {
  material_delay_days: 'Material delay',
  rfis_pending: 'RFIs pending',
  labour_strength_pct: 'Labour strength',
  weather_disruption_days: 'Weather disruption',
  equipment_downtime_pct: 'Equipment downtime',
  safety_incident_rate: 'Safety incident rate',
  vendor_payment_pending: 'Vendor payment',
}

function formatFactorValue(key, value) {
  if (key === 'safety_incident_rate') return ['Low', 'Medium', 'High'][value]
  if (key === 'vendor_payment_pending') return value ? 'Pending' : 'Released'
  if (key === 'labour_strength_pct' || key === 'equipment_downtime_pct') return `${value}%`
  if (key === 'material_delay_days' || key === 'weather_disruption_days') return `${value}d`
  return value
}

function ConfidenceBar({ confidence }) {
  const color = confidence >= 70 ? 'var(--green)' : confidence >= 40 ? 'var(--orange)' : 'var(--muted)'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ width: 40, height: 4, background: 'rgba(255,255,255,0.08)', borderRadius: 3 }}>
        <div style={{ width: `${confidence}%`, height: 4, borderRadius: 3, background: color }} />
      </div>
      <span style={{ fontSize: 10, fontWeight: 700, color }}>{confidence}%</span>
    </div>
  )
}

export default function Upload({ onNavigate }) {
  const { addEvents, setFactorsIfDefault } = useProject()
  const [file, setFile] = useState(null)
  const [method, setMethod] = useState('hybrid')
  const [stage, setStage] = useState('idle')  // idle | analysing | done | error
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState(null)
  const [eventsAdded, setEventsAdded] = useState(false)
  const [factorsApplied, setFactorsApplied] = useState(false)

  // Auto-pipeline: drop a file → upload + AI analysis run together server-side →
  // factors and events apply automatically. No "Analyse Document" click needed.
  const onDrop = useCallback(async (accepted, rejected) => {
    if (rejected.length > 0) {
      setStage('error')
      setError('Unsupported file type. Use PDF, DOCX, XLSX, CSV, or TXT.')
      return
    }
    const f = accepted[0]
    setFile(f)
    setStage('analysing')
    setError('')
    setAnalysis(null)
    setEventsAdded(false)
    setFactorsApplied(false)

    try {
      const res = await api.processDocument(f, method)
      setAnalysis(res)
      setStage('done')

      // Auto-apply: factors fill in immediately (only ones still at default),
      // events are added straight away — this is the no-manual-step pipeline.
      if (res.inferred_factors && Object.keys(res.inferred_factors).length > 0) {
        setFactorsIfDefault(res.inferred_factors, res.factor_insights)
        setFactorsApplied(true)
      }
      if (res.extracted_events?.length) {
        addEvents(res.extracted_events)
        setEventsAdded(true)
      }
    } catch (err) {
      setStage('error')
      setError(err.message)
    }
  }, [addEvents, setFactorsIfDefault, method])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({ onDrop, multiple: false })

  return (
    <div style={{ padding: '22px 24px' }}>
      <PageHeader title="Upload Site Document" subtitle="Drop a report — AI analyses it and updates your dashboard automatically, no button click needed" />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, alignItems: 'start' }}>
        <Card>
          <SectionTitle style={{ marginBottom: 14 }}>Document Upload</SectionTitle>
          <label style={{display:'block', marginBottom:12, fontSize:13}}>
            Extraction method{' '}
            <select value={method} disabled={stage === 'analysing'} onChange={e => setMethod(e.target.value)}>
              <option value="hybrid">Hybrid · local reading + AI</option>
              <option value="direct">Direct AI · send original file</option>
            </select>
          </label>
          <p style={{fontSize:12, color:'var(--text-muted)'}}>
            {method === 'direct' ? 'Sends the entire file to configured providers. Requires file support.'
              : 'Sends extracted text and PDF page images to configured providers.'}
          </p>
          <div {...getRootProps()} style={{
            border: `2px dashed ${isDragActive ? 'rgba(56,189,248,0.6)' : 'rgba(255,255,255,0.12)'}`,
            borderRadius: 10, padding: '32px 20px', textAlign: 'center', cursor: 'pointer',
            background: isDragActive ? 'rgba(56,189,248,0.04)' : 'transparent',
          }}>
            <input {...getInputProps()} />
            <div style={{ fontSize: 32, marginBottom: 10 }}>{stage === 'analysing' ? '🤖' : '📄'}</div>
            <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: 4 }}>
              {stage === 'analysing'
                ? 'AI is analysing your document…'
                : isDragActive ? 'Drop it here' : 'Drop your file here or click to browse'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {stage === 'analysing' ? 'Extracting events, risk signals, and factor values' : 'Supports PDF, DOCX, XLSX, CSV, TXT'}
            </div>
          </div>

          {stage === 'analysing' && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--blue)' }}>
              <Spinner /> {file?.name}
            </div>
          )}
          {stage === 'done' && file && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--blue)', fontWeight: 600, marginBottom: 4 }}>{file.name}</div>
              <div style={{ fontSize: 12, color: 'var(--green)', fontWeight: 500 }}>✓ Analysed automatically</div>
            </div>
          )}
          {stage === 'error' && <div style={{ marginTop: 14, fontSize: 12, color: 'var(--red)', fontWeight: 500 }}>✗ {error}</div>}

          {factorsApplied && (
            <div className="animate-fade-in" style={{ marginTop: 12, fontSize: 12, color: 'var(--green)', fontWeight: 600 }}>
              ✓ Risk Factor sliders updated automatically on Setup
            </div>
          )}
          {eventsAdded && (
            <div className="animate-fade-in" style={{ marginTop: 6, fontSize: 12, color: 'var(--green)', fontWeight: 600 }}>
              ✓ Events added to project — <span style={{ color: 'var(--blue)', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => onNavigate('setup')}>view in Setup</span>
            </div>
          )}
        </Card>

        <Card>
          <SectionTitle style={{ marginBottom: 14 }}>AI Risk Extraction</SectionTitle>
          {stage === 'idle' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 200, color: '#475569', textAlign: 'center' }}>
              <div style={{ fontSize: 32, marginBottom: 10 }}>🧠</div>
              <div style={{ fontSize: 13 }}>Drop a document — analysis<br />starts automatically</div>
            </div>
          )}
          {stage === 'analysing' && <AIResponseBox loading text="" />}
          {stage === 'error' && <div style={{ fontSize: 13, color: 'var(--red)' }}>Error: {error}</div>}

          {stage === 'done' && analysis && (
            <div className="animate-fade-in">
              <div style={{ fontSize: 13, color: 'var(--sub)', lineHeight: 1.7, marginBottom: 16, padding: '12px 14px', background: 'var(--surface2)', borderRadius: 8 }}>
                {analysis.summary}
              </div>

              {analysis.signals?.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 11, color: 'var(--blue2)', letterSpacing: '1px', textTransform: 'uppercase', fontWeight: 700, marginBottom: 10 }}>Extracted Risk Signals</div>
                  {analysis.signals.map((s, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                      <Badge color={SEVERITY_COLOR[s.severity] || 'var(--sub)'} style={{ flexShrink: 0, marginTop: 1 }}>{s.category}</Badge>
                      <div><div style={{ fontSize: 13, color: 'var(--text)' }}>{s.description}</div><div style={{ fontSize: 11, color: SEVERITY_COLOR[s.severity] || 'var(--muted)', fontWeight: 600, marginTop: 2 }}>{s.severity} Severity</div></div>
                    </div>
                  ))}
                </div>
              )}

              {analysis.factor_insights && Object.keys(analysis.factor_insights).length > 0 && (
                <div>
                  <div style={{ fontSize: 11, color: 'var(--green)', letterSpacing: '1px', textTransform: 'uppercase', fontWeight: 700, marginBottom: 10 }}>
                    Smart Slider Updates
                  </div>
                  {Object.entries(analysis.factor_insights).map(([key, insight]) => (
                    <div key={key} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{FACTOR_LABELS[key]}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong style={{ fontSize: 13, color: 'var(--blue)' }}>{formatFactorValue(key, insight.value)}</strong>
                          <ConfidenceBar confidence={insight.confidence} />
                        </div>
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>{insight.reason}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
