import React, { useState } from 'react'
import { useProject } from '../ProjectContext.jsx'
import { Button, Card, SectionTitle, PageHeader, Spinner } from '../components/ui.jsx'
import { api } from '../api.js'

const SEVERITY_COLOR = { High: 'var(--red)', Medium: 'var(--orange)', Low: 'var(--yellow)' }

function EventCard({ event, isNew, projectId }) {
  return (
    <div className={isNew ? 'animate-slide-in' : ''} style={{
      display: 'flex', alignItems: 'flex-start', gap: 14, background: 'var(--surface)',
      borderRadius: 14, padding: '16px 20px', borderLeft: `4px solid ${SEVERITY_COLOR[event.severity] || 'var(--blue2)'}`,
    }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontSize: 11, color: 'var(--muted)', letterSpacing: 1, textTransform: 'uppercase', fontWeight: 600, marginBottom: 3 }}>{event.date} · {event.category}</div>
        <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)', marginBottom: 3 }}>{event.title}</div>
        <div style={{ fontSize: 12, color: 'var(--sub)', lineHeight: 1.5 }}>{event.description}</div>
        {event.source_file_id && projectId && <a href={`/api/projects/${projectId}/workspace/files/${event.source_file_id}`} target="_blank" rel="noreferrer">View original source</a>}
        <span style={{ display: 'inline-block', marginTop: 6, fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 5, color: SEVERITY_COLOR[event.severity], background: `color-mix(in srgb, ${SEVERITY_COLOR[event.severity]} 14%, transparent)` }}>
          {event.severity} severity
        </span>
      </div>
    </div>
  )
}

function VerificationRound({ round }) {
  return (
    <div style={{
      background: round.verifier_approved ? 'rgba(34,197,94,0.05)' : 'rgba(239,68,68,0.05)',
      border: `1px solid ${round.verifier_approved ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)'}`,
      borderRadius: 10, padding: '14px 16px', marginBottom: 10,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--blue2)', background: 'rgba(59,130,246,.12)', borderRadius: 5, padding: '2px 8px' }}>Round {round.round}</span>
        <span style={{ fontSize: 11, fontWeight: 700, color: round.verifier_approved ? 'var(--green)' : 'var(--orange)' }}>
          {round.verifier_approved ? '✓ Verifier Approved' : '✗ Verifier Rejected'}
        </span>
        <span style={{ fontSize: 11, color: 'var(--muted)', marginLeft: 'auto' }}>Confidence: {round.verifier_confidence}%</span>
      </div>

      <div style={{ marginBottom: 8 }}>
        <div style={{ fontSize: 10, color: 'var(--blue)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 4 }}>Analyst Output</div>
        <div style={{ fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 }}>{round.analyst_output}</div>
      </div>

      <div>
        <div style={{ fontSize: 10, color: round.verifier_approved ? 'var(--green)' : 'var(--red)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.6px', marginBottom: 4 }}>Verifier Critique</div>
        <div style={{ fontSize: 12, color: 'var(--sub)', lineHeight: 1.6 }}>{round.verifier_critique}</div>
      </div>
    </div>
  )
}

export default function Timeline() {
  const { events, computed, projectName, activeProject } = useProject()
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showTrail, setShowTrail] = useState(false)

  if (!computed && !activeProject) {
    return (
      <div style={{ padding: '60px 24px', textAlign: 'center' }}>
        <div style={{ fontSize: 32, marginBottom: 12 }}>🕐</div>
        <h1 style={{ marginBottom: 8 }}>No project data yet</h1>
        <p>Go to Setup to enter project details and events.</p>
      </div>
    )
  }

  async function runAnalysis() {
    setError('')
    setLoading(true)
    setResult(null)
    try {
      const res = await api.timelineForeaction({
        project_name: projectName || 'Project',
        project_id: activeProject?.id,
        events,
        pri: computed?.pri || 5,
      })
      setResult(res)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ padding: '22px 24px' }}>
      <PageHeader title="Event Timeline" subtitle="Project events and AI cascade analysis, verified by a second agent" />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 680, margin: '0 auto 24px' }}>
        {events.length === 0 ? (
          <div style={{ color: 'var(--muted)', fontSize: 13, padding: 20, textAlign: 'center' }}>No events recorded. Add some on the Setup page.</div>
        ) : events.map((e, i) => <EventCard key={i} event={e} projectId={activeProject?.id} />)}
      </div>

      {events.length > 0 && (
        <div style={{ maxWidth: 680, margin: '0 auto' }}>
          {error && <p role="alert">{error}</p>}
          <Button onClick={runAnalysis} disabled={loading} style={{ width: '100%', justifyContent: 'center' }}>
            {loading ? <><Spinner /> Running Analyst ⇄ Verifier loop…</> : '✦ Run AI Cascade Analysis (Multi-Agent Verified)'}
          </Button>

          {result && (
            <div className="animate-fade-in" style={{ marginTop: 16 }}>
              <Card style={{ borderColor: result.approved ? 'rgba(34,197,94,0.3)' : 'rgba(249,115,22,0.3)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 6,
                    color: result.approved ? 'var(--green)' : 'var(--orange)',
                    background: result.approved ? 'rgba(34,197,94,.12)' : 'rgba(249,115,22,.12)',
                  }}>
                    {result.approved ? '✓ Verified' : '⚠ Max Rounds Reached — Unresolved'}
                  </span>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{result.rounds_used} of {result.max_rounds} rounds used</span>
                </div>

                <SectionTitle>Final Cascade Analysis</SectionTitle>
                <div style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.7, marginBottom: 14 }}>{result.foreaction}</div>

                <button onClick={() => setShowTrail(!showTrail)} style={{ background: 'none', border: 'none', color: 'var(--blue)', fontSize: 12, fontWeight: 600, cursor: 'pointer', padding: 0 }}>
                  {showTrail ? '▼' : '▶'} {showTrail ? 'Hide' : 'Show'} full verification trail ({result.rounds_used} round{result.rounds_used > 1 ? 's' : ''})
                </button>

                {showTrail && (
                  <div style={{ marginTop: 14 }}>
                    {result.verification_trail.map(r => <VerificationRound key={r.round} round={r} />)}
                  </div>
                )}
              </Card>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
