import React from 'react'
import { useProject } from '../ProjectContext.jsx'
import { Card, SectionTitle, PageHeader } from '../components/ui.jsx'

const COLOR_MAP = { red: 'var(--red)', orange: 'var(--orange)', yellow: 'var(--yellow)', green: 'var(--green)' }
const ICON_BG = { red: 'rgba(239,68,68,.14)', orange: 'rgba(249,115,22,.14)', yellow: 'rgba(234,179,8,.14)', green: 'rgba(34,197,94,.14)' }

function NoData() {
  return (
    <div style={{ padding: '60px 24px', textAlign: 'center' }}>
      <div style={{ fontSize: 32, marginBottom: 12 }}>📋</div>
      <h1 style={{ marginBottom: 8 }}>No project data yet</h1>
      <p>Go to Setup to enter project details and run the analysis.</p>
    </div>
  )
}

// ── Decision Panel ────────────────────────────────────────────────────────────
export function Decision() {
  const { computed } = useProject()
  if (!computed) return <NoData />

  const { pri, risk_label, risk_color, decision_reasons, recommendations, impact, project_name } = computed
  const c = COLOR_MAP[risk_color] || 'var(--red)'

  return (
    <div style={{ padding: '22px 24px' }}>
      <PageHeader title="Decision Intelligence" subtitle={`Why is ${project_name}'s Risk Index elevated? What should you do next?`} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: 16 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Card>
            <DecCardTitle>Primary Risk Drivers</DecCardTitle>
            <ul style={{ listStyle: 'none' }}>
              {decision_reasons.map((r, i) => (
                <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '9px 0', borderBottom: i < decision_reasons.length - 1 ? '1px solid rgba(255,255,255,.05)' : 'none' }}>
                  <div style={{ width: 26, height: 26, borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, flexShrink: 0, marginTop: 1, background: ICON_BG[r.color] }}>{r.icon}</div>
                  <div><div style={{ fontWeight: 600, marginBottom: 2, fontSize: 13, color: 'var(--text)' }}>{r.title}</div><div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.sub}</div></div>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <DecCardTitle>Predicted Impact</DecCardTitle>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <ImpactTile label="Schedule Delay" value={`${impact.delay_days_low}–${impact.delay_days_high} days`} color="var(--red)" />
              <ImpactTile label="Additional Cost" value={`₹${impact.cost_cr} Cr`} color="var(--orange)" />
              <div style={{ gridColumn: '1/-1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'rgba(239,68,68,.07)', border: '1px solid rgba(239,68,68,.2)', borderRadius: 10, padding: '13px 15px' }}>
                <div><div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 5 }}>Probability</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--blue)' }}>{impact.probability_pct}%</div></div>
                <div style={{ flex: 1, margin: '0 14px', height: 5, background: 'rgba(255,255,255,.08)', borderRadius: 3 }}><div style={{ height: 5, borderRadius: 3, background: 'linear-gradient(90deg,var(--red),var(--orange))', width: `${impact.probability_pct}%` }} /></div>
                <div style={{ fontSize: 13, color: 'var(--sub)', fontWeight: 600 }}>{impact.probability_pct}%</div>
              </div>
            </div>
          </Card>

          <Card>
            <DecCardTitle>Recommended Actions</DecCardTitle>
            <ul style={{ listStyle: 'none' }}>
              {recommendations.map((r, i) => (
                <li key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 0', borderBottom: i < recommendations.length - 1 ? '1px solid rgba(255,255,255,.05)' : 'none' }}>
                  <div style={{ width: 20, height: 20, borderRadius: 5, background: 'rgba(34,197,94,.14)', border: '1px solid rgba(34,197,94,.28)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginTop: 2, color: 'var(--green)', fontSize: 11, fontWeight: 700 }}>✓</div>
                  <div><div style={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5 }}>{r.text}</div><div style={{ fontSize: 10, fontWeight: 600, color: 'var(--orange)', textTransform: 'uppercase', marginTop: 2 }}>{r.priority}</div></div>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'var(--surface)', border: `1px solid color-mix(in srgb, ${c} 30%, transparent)`, borderRadius: 'var(--radius)', padding: 18, textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: 1, textTransform: 'uppercase' }}>Current PRI</div>
            <div style={{ fontSize: 64, fontWeight: 800, color: c, lineHeight: 1 }}>{pri}</div>
            <div style={{ display: 'inline-block', marginTop: 8, fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 5, background: `color-mix(in srgb, ${c} 14%, transparent)`, border: `1px solid color-mix(in srgb, ${c} 30%, transparent)`, color: c }}>{risk_label}</div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Intelligence (Explainability) ─────────────────────────────────────────────
export function Intelligence() {
  const { computed } = useProject()
  if (!computed) return <NoData />

  const { pri, risk_color, factor_breakdown } = computed
  const c = COLOR_MAP[risk_color] || 'var(--red)'

  const factors = [
    { icon: '📦', name: 'Material Delay', key: 'material', weight: 20, color: 'var(--red)' },
    { icon: '⚠️', name: 'Safety', key: 'safety', weight: 20, color: 'var(--yellow)' },
    { icon: '👷', name: 'Labour', key: 'labour', weight: 15, color: 'var(--orange)' },
    { icon: '📋', name: 'RFIs Pending', key: 'rfi', weight: 15, color: 'var(--blue2)' },
    { icon: '🌧️', name: 'Weather', key: 'weather', weight: 10, color: 'var(--cyan)' },
    { icon: '🔧', name: 'Equipment', key: 'equipment', weight: 10, color: 'var(--purple)' },
    { icon: '💳', name: 'Vendor Payments', key: 'vendor', weight: 10, color: 'var(--green)' },
  ]

  return (
    <div style={{ padding: '22px 24px' }}>
      <PageHeader title="Decision Intelligence" subtitle="Live factor-weight breakdown — actual computed contribution to PRI" />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, alignItems: 'start' }}>
        <Card>
          <SectionTitle style={{ marginBottom: 14 }}>Factor Contribution (Actual Values)</SectionTitle>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7 }}>
            {factors.map(f => (
              <span key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: 'var(--sub)' }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: f.color, display: 'inline-block' }} />
                {f.name}: {factor_breakdown[f.key]}pts
              </span>
            ))}
          </div>
        </Card>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: 'linear-gradient(135deg,rgba(59,130,246,.1),rgba(6,182,212,.05))', border: '1px solid rgba(59,130,246,.2)', borderRadius: 'var(--radius)', padding: 22, textAlign: 'center' }}>
            <div style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 5 }}>Composite PRI</div>
            <div style={{ fontSize: 72, fontWeight: 800, color: c, lineHeight: 1 }}>{pri}</div>
          </div>

          <Card>
            <SectionTitle style={{ marginBottom: 10 }}>Factor Breakdown</SectionTitle>
            {factors.map(f => {
              const val = factor_breakdown[f.key]
              const fillPct = Math.min(100, (val / f.weight) * 100)
              return (
                <div key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 0', borderBottom: '1px solid rgba(255,255,255,.05)' }}>
                  <span style={{ fontSize: 15, width: 26, textAlign: 'center', flexShrink: 0 }}>{f.icon}</span>
                  <span style={{ fontSize: 13, color: 'var(--sub)', flex: 1 }}>{f.name}</span>
                  <div style={{ flex: 2, height: 4, background: 'rgba(255,255,255,.08)', borderRadius: 3 }}>
                    <div style={{ height: 4, borderRadius: 3, background: f.color, width: `${fillPct}%` }} />
                  </div>
                  <span style={{ fontSize: 12, fontWeight: 700, color: f.color, minWidth: 50, textAlign: 'right' }}>{val}/{f.weight}</span>
                </div>
              )
            })}
          </Card>
        </div>
      </div>
    </div>
  )
}

// ── Architecture (static — unchanged) ─────────────────────────────────────────
export function Architecture() {
  const sources = ['📊 SAP ERP','📅 Primavera P6','🏗️ BIM Model','📡 IoT Sensors','📄 Site Reports','🌧️ Weather API']
  const integrations = [
    { label: '📊 Primavera', color: 'var(--blue)' }, { label: '🗄️ SAP', color: 'var(--orange)' },
    { label: '🏗️ BIM', color: '#818cf8' }, { label: '🚁 Drone Monitoring', color: 'var(--cyan)' },
    { label: '📡 IoT Sensors', color: 'var(--green)' }, { label: '🌐 Digital Twin', color: '#c084fc' },
  ]
  return (
    <div style={{ padding: '22px 24px' }}>
      <PageHeader title="System Architecture" subtitle="How Project Karma ingests, processes, and delivers risk intelligence" />
      <div style={{ maxWidth: 700, margin: '0 auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <Tier label="Data Sources">{sources.map(s => <ArchNode key={s}>{s}</ArchNode>)}</Tier>
          <Connector />
          <Tier label="Intelligence Layer"><ArchNode variant="engine">⚡ Risk Engine · Live PRI Computation</ArchNode></Tier>
          <Connector />
          <Tier label="Verification"><ArchNode variant="output">🔁 Multi-Agent Analysis (Analyst + Verifier)</ArchNode></Tier>
          <Connector />
          <Tier><ArchNode variant="pm">👤 Project Director</ArchNode></Tier>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 14, marginTop: 28 }}>
          {[
            { color: 'var(--blue2)', label: 'Ingestion', text: 'User-entered factors, manual events, AI-extracted events from uploaded documents.' },
            { color: 'var(--cyan)', label: 'Processing', text: 'Weighted factor model computed live from inputs — no hardcoded values.' },
            { color: 'var(--green)', label: 'Delivery', text: 'Dashboard, decision panel, what-if simulation, multi-agent verified cascade analysis.' },
          ].map(c => (
            <Card key={c.label}>
              <div style={{ fontSize: 11, color: c.color, letterSpacing: 1, textTransform: 'uppercase', fontWeight: 600, marginBottom: 9 }}>{c.label}</div>
              <div style={{ fontSize: 13, color: 'var(--sub)', lineHeight: 1.7 }}>{c.text}</div>
            </Card>
          ))}
        </div>
        <Card style={{ marginTop: 16 }}>
          <SectionTitle style={{ marginBottom: 14 }}>Future Integrations</SectionTitle>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 9 }}>
            {integrations.map(({ label, color }) => (
              <div key={label} style={{ background: `color-mix(in srgb, ${color} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 25%, transparent)`, borderRadius: 8, padding: '7px 14px', fontSize: 13, color, fontWeight: 500 }}>{label}</div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  )
}

function DecCardTitle({ children }) {
  return <div style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}><span style={{ width: 4, height: 14, background: 'var(--blue2)', borderRadius: 2, display: 'inline-block' }} />{children}</div>
}
function ImpactTile({ label, value, color }) {
  return <div style={{ background: 'rgba(255,255,255,.04)', borderRadius: 10, padding: '13px 15px' }}><div style={{ fontSize: 11, color: 'var(--muted)', textTransform: 'uppercase', marginBottom: 5 }}>{label}</div><div style={{ fontSize: 20, fontWeight: 700, color }}>{value}</div></div>
}
function Tier({ label, children }) {
  return <div style={{ width: '100%' }}>{label && <div style={{ fontSize: 10, color: '#475569', letterSpacing: '1.5px', textTransform: 'uppercase', marginBottom: 4, textAlign: 'center' }}>{label}</div>}<div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', margin: '10px 0' }}>{children}</div></div>
}
function ArchNode({ children, variant }) {
  const variants = {
    engine: { background: 'linear-gradient(135deg,rgba(59,130,246,.15),rgba(6,182,212,.1))', borderColor: 'rgba(59,130,246,.4)', color: 'var(--blue)', fontSize: 14, fontWeight: 700, minWidth: 220, padding: '14px 20px' },
    output: { background: 'linear-gradient(135deg,rgba(34,197,94,.12),rgba(16,185,129,.08))', borderColor: 'rgba(34,197,94,.3)', color: 'var(--green)', fontSize: 14, fontWeight: 700, minWidth: 220, padding: '14px 20px' },
    pm: { background: 'linear-gradient(135deg,rgba(168,85,247,.12),rgba(139,92,246,.08))', borderColor: 'rgba(168,85,247,.3)', color: '#c084fc', fontSize: 14, fontWeight: 700, minWidth: 160, padding: '14px 20px' },
    default: { background: 'var(--surface)', borderColor: 'var(--border)', color: '#cbd5e1', fontSize: 12, fontWeight: 500, minWidth: 90, padding: '11px 16px' },
  }
  const s = variants[variant] || variants.default
  return <div style={{ ...s, border: `1px solid ${s.borderColor}`, borderRadius: 10, textAlign: 'center' }}>{children}</div>
}
function Connector() {
  return <div style={{ width: 2, height: 22, background: 'linear-gradient(to bottom,transparent,var(--blue2) 50%,transparent)', margin: '0 auto' }} />
}
