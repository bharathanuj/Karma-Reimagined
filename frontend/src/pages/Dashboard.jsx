import React from 'react'
import { useProject } from '../ProjectContext.jsx'
import { useWorkspace } from '../WorkspaceContext.jsx'
import { Card, SectionTitle, RiskBar, PulseDot, Badge } from '../components/ui.jsx'

// All non-accent risk mapping stays monotone — only "red" pops as the alarm colour
function riskAccent(color) {
  if (color === 'red' || color === 'orange') return 'var(--accent)'
  return 'var(--text-secondary)'
}

function PRIGauge({ pri, color, label }) {
  const full = 408
  const offset = full - (pri / 100) * full
  const stroke = riskAccent(color)

  return (
    <div style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius-lg)',
      padding: '24px 28px',
      display: 'flex',
      alignItems: 'center',
      gap: 28,
      flexWrap: 'wrap',
    }}>
      <div style={{ position: 'relative', width: 150, height: 150, flexShrink: 0 }}>
        <svg viewBox="0 0 160 160" width="150" height="150">
          <circle cx="80" cy="80" r="65" fill="none" stroke="var(--surface-3)" strokeWidth="6" />
          <circle cx="80" cy="80" r="65" fill="none"
            stroke={stroke} strokeWidth="6"
            strokeDasharray={full} strokeDashoffset={offset}
            strokeLinecap="round"
            transform="rotate(-90 80 80)"
            style={{ transition: 'stroke-dashoffset .6s ease' }}
          />
        </svg>
        <div style={{
          position: 'absolute', top: '50%', left: '50%',
          transform: 'translate(-50%,-50%)', textAlign: 'center',
        }}>
          <div data-testid="pri-score" style={{ fontSize: 44, fontWeight: 600, lineHeight: 1, color: stroke, letterSpacing: '-0.02em' }}>{pri}</div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: 1.5, textTransform: 'uppercase', marginTop: 4 }}>/ 100</div>
        </div>
      </div>

      <div style={{ flex: 1, minWidth: 200 }}>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', letterSpacing: '0.5px', textTransform: 'uppercase', marginBottom: 10 }}>
          Project Risk Index
        </div>
        <Badge color={stroke} style={{ marginBottom: 14 }}>
          <PulseDot color={stroke} /> {label}
        </Badge>
        <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          Calculated from seven risk factors using the selected scoring version and weights.
        </div>
      </div>
    </div>
  )
}

function AlertCard({ severity, title, subtitle, onClick }) {
  // In AETHELGARD-style monotone, critical = red, high/medium = graded gray
  const isCritical = severity === 'critical'
  const color = isCritical ? 'var(--accent)' : 'var(--text-secondary)'

  return (
    <div onClick={onClick} style={{
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderLeft: `2px solid ${color}`,
      borderRadius: 'var(--radius)',
      padding: '12px 16px',
      cursor: 'pointer',
      transition: 'background .15s',
    }}
      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
      onMouseLeave={e => e.currentTarget.style.background = 'var(--surface)'}
    >
      <div style={{ fontSize: 10, fontWeight: 600, letterSpacing: '1px', textTransform: 'uppercase', color, marginBottom: 4 }}>
        {isCritical ? 'Critical' : severity === 'high' ? 'High' : 'Medium'}
      </div>
      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', marginBottom: 3 }}>{title}</div>
      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{subtitle}</div>
    </div>
  )
}

export default function Dashboard({ onNavigate, onOpenWorkspace }) {
  const { computed, projectName, weights } = useProject()
  const { state } = useWorkspace()

  if (!computed) {
    if (state?.activities.length) return <div className="workspace"><section className="workspace-card">
      <h2>Risk assessment</h2><p>Calculate PRI from the current project factors to add its risk indicators.</p>
      <a href="#risk-assessment">Review risk factors</a>
    </section></div>
    return (
      <div style={{ padding: '80px 24px', textAlign: 'center' }}>
        <h1 style={{ marginBottom: 8 }}>Your project dashboard</h1>
        <p>Load a project to see its approved schedule and verified progress, or set up a risk assessment.</p>
        <div className="empty-actions"><button onClick={onOpenWorkspace}>Open workspace</button><button onClick={() => onNavigate('setup')}>Set up project</button></div>
      </div>
    )
  }

  const { pri, risk_label, risk_color, risk_bars, decision_reasons } = computed
  const accentColor = riskAccent(risk_color)

  const topReasons = (decision_reasons || []).slice(0, 3)
  const severityFor = (i) => i === 0 ? 'critical' : i === 1 ? 'high' : 'medium'

  const riskBarItems = [
    { label: 'Schedule', value: risk_bars.schedule },
    { label: 'Cost',     value: risk_bars.cost },
    { label: 'Safety',   value: risk_bars.safety },
    { label: 'Quality',  value: risk_bars.quality },
    { label: 'Contract', value: risk_bars.contract },
  ]

  return (
    <div style={{ padding: '24px', maxWidth:1440, margin:'auto' }}>
      {projectName && !state?.activities.length && (
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 3 }}>Project</div>
          <h1>{projectName}</h1>
        </div>
      )}

      <div className="dashboard-primary" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 16 }}>
        <PRIGauge pri={pri} color={risk_color} label={risk_label} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <SectionTitle style={{ marginBottom: 4 }}>Active Alerts</SectionTitle>
          {topReasons.length > 0 ? topReasons.map((r, i) => (
            <AlertCard key={i} severity={severityFor(i)} title={r.title} subtitle={r.sub} onClick={() => onNavigate('decision')} />
          )) : (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>No active alerts.</div>
          )}
        </div>
      </div>

      <div className="dashboard-metrics" style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 14, marginBottom: 16 }}>
        <Card>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 10 }}>
            Scoring version
          </div>
          <div style={{ fontSize: 32, fontWeight: 600, color: 'var(--text)', letterSpacing: '-0.02em' }}>
            {computed.formula_version || 'pri-v1'}
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 10 }}>
            Active risk drivers
          </div>
          <div style={{ fontSize: 32, fontWeight: 600, color: 'var(--text)', letterSpacing: '-0.02em' }}>
            {Object.values(computed.factor_breakdown || {}).filter(value => value > 0).length}
          </div>
        </Card>

        <Card>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '1px', textTransform: 'uppercase', marginBottom: 10 }}>
            Total assigned weight
          </div>
          <div style={{ fontSize: 32, fontWeight: 600, color: accentColor, letterSpacing: '-0.02em' }}>
            {Object.values(weights || computed.weights || {}).reduce((sum, value) => sum + value, 0)}
          </div>
        </Card>
      </div>

      <Card>
        <SectionTitle>Factor-based risk indicators</SectionTitle>
        <div className="dashboard-indicators" style={{ display: 'grid', gridTemplateColumns: 'repeat(5,1fr)', gap: 24 }}>
          {riskBarItems.map(b => (
            <RiskBar
              key={b.label}
              label={b.label}
              value={b.value}
              color={b.value >= 65 ? 'var(--accent)' : 'var(--text-secondary)'}
            />
          ))}
        </div>
      </Card>
    </div>
  )
}
