import React, { useState } from 'react'
import { useProject } from '../ProjectContext.jsx'
import { Card, SectionTitle, Button, AIResponseBox, PageHeader } from '../components/ui.jsx'
import { api } from '../api.js'

function Slider({ label, min, max, value, onChange, displayValue }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 7 }}>
        <span style={{ fontSize: 13, fontWeight: 500, color: '#cbd5e1' }}>{label}</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--blue)', background: 'rgba(56,189,248,0.1)', border: '1px solid rgba(56,189,248,0.2)', borderRadius: 6, padding: '2px 9px', minWidth: 60, textAlign: 'center' }}>{displayValue}</span>
      </div>
      <input type="range" min={min} max={max} value={value} onChange={e => onChange(Number(e.target.value))}
        aria-label={label}
        style={{ width: '100%', accentColor: 'var(--blue2)', cursor: 'pointer' }} />
    </div>
  )
}

export default function WhatIf() {
  const { factors, computed, projectName } = useProject()
  const [sim, setSim] = useState(factors)
  const [result, setResult] = useState(null)
  const [aiText, setAiText] = useState('')
  const [aiLoading, setAiLoading] = useState(false)

  if (!computed) {
    return (
      <div style={{ padding: '60px 24px', textAlign: 'center' }}>
        <div style={{ fontSize: 32, marginBottom: 12 }}>🧪</div>
        <h1 style={{ marginBottom: 8 }}>No baseline to simulate against</h1>
        <p>Run the analysis on the Setup page first.</p>
      </div>
    )
  }

  const baseline = computed.pri
  const set = (patch) => setSim(prev => ({ ...prev, ...patch }))

  async function runSim() {
    setAiText('')
    const res = await api.computeProject({ factors: sim, project_name: projectName, use_ai_weights: false })
    setResult(res)
  }

  async function getAI() {
    setAiLoading(true)
    try {
      const res = await api.analyseSimulation({ factors: sim, project_name: projectName })
      setResult(res)
      setAiText(res.analysis)
    } catch (e) {
      setAiText(`Error: ${e.message}`)
    } finally {
      setAiLoading(false)
    }
  }

  const delta = result ? baseline - result.pri : null

  return (
    <div style={{ padding: '22px 24px' }}>
      <PageHeader title="What-If Simulation" subtitle="Adjust parameters and see how PRI responds. Request AI analysis separately." />
      <div className="whatif-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        <Card>
          <SectionTitle style={{ marginBottom: 18 }}>Adjust Scenario Parameters</SectionTitle>
          <Slider label="Material delay" min={0} max={20} value={sim.material_delay_days} displayValue={`${sim.material_delay_days} days`}
            onChange={v => set({ material_delay_days: v })} />
          <Slider label="RFIs pending" min={0} max={20} value={sim.rfis_pending} displayValue={sim.rfis_pending}
            onChange={v => set({ rfis_pending: v })} />
          <Slider label="Labour strength" min={40} max={120} value={sim.labour_strength_pct} displayValue={`${sim.labour_strength_pct}%`}
            onChange={v => set({ labour_strength_pct: v })} />
          <Slider label="Vendor payment" min={0} max={1} value={sim.vendor_payment_pending ? 1 : 0} displayValue={sim.vendor_payment_pending ? 'Pending' : 'Released'}
            onChange={v => set({ vendor_payment_pending: v === 1 })} />
          <Slider label="Safety incident rate" min={0} max={2} value={sim.safety_incident_rate} displayValue={['Low','Medium','High'][sim.safety_incident_rate]}
            onChange={v => set({ safety_incident_rate: v })} />
          <Button onClick={runSim} style={{ width: '100%', justifyContent: 'center', marginTop: 4 }}>Recalculate Risk →</Button>
        </Card>

        <Card style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <SectionTitle>Simulation Output</SectionTitle>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 3 }}>Baseline PRI</div>
              <div style={{ fontSize: 48, fontWeight: 800, color: 'var(--red)' }}>{baseline}</div>
            </div>
            <div style={{ fontSize: 24, color: '#334155' }}>→</div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 3 }}>Projected PRI</div>
              <div data-testid="scenario-pri" style={{ fontSize: 48, fontWeight: 800, color: result ? (result.pri >= 65 ? 'var(--red)' : result.pri >= 45 ? 'var(--orange)' : 'var(--green)') : 'var(--muted)' }}>
                {result ? result.pri : '—'}
              </div>
            </div>
          </div>

          {result && delta !== 0 && (
            <div style={{ background: delta > 0 ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)', border: `1px solid ${delta > 0 ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)'}`, borderRadius: 10, padding: '13px 15px' }}>
              <div style={{ fontSize: 13, color: 'var(--sub)' }}>
                {delta > 0 ? `Improves risk by ${delta} points` : `Worsens risk by ${Math.abs(delta)} points`} — {result.risk_label}
              </div>
            </div>
          )}

          {result && (
            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
              <Button onClick={getAI} variant="ghost" disabled={aiLoading}>{aiLoading ? '…' : '✦'} Generate AI Foreaction</Button>
              <AIResponseBox text={aiText} loading={aiLoading} />
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
