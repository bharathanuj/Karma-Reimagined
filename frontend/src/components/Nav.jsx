import React from 'react'
import { useTheme } from '../ThemeContext.jsx'

const PAGES = ['setup', 'dashboard', 'tracker', 'vendors', 'site', 'contracts', 'decision', 'timeline', 'whatif', 'architecture']
const PAGE_LABELS = ['Setup', 'Dashboard', 'Tracker', 'Vendors', 'Site Updates', 'Contracts & Claims', 'Decision', 'Timeline', 'What-If', 'Architecture']

function AIStatus() {
  const [status, setStatus] = React.useState(null)
  React.useEffect(() => {
    const controller = new AbortController()
    const update = async () => {
      try {
        const res = await fetch('/api/ai/status', { signal: controller.signal })
        if (res.ok) setStatus(await res.json())
        else setStatus(null)
      } catch { if (!controller.signal.aborted) setStatus(null) }
    }
    update()
    const timer = setInterval(update, 5000)
    return () => { clearInterval(timer); controller.abort() }
  }, [])
  const provider = status?.active_provider || (status?.demo_mode ? 'demo' :
    status?.configured?.length ? 'ready' : 'unavailable')
  const color = provider === 'primary' ? '#22ad72' :
    ['local', 'fallback'].includes(provider) ? '#da941d' : '#888'
  const label = {
    primary:'Cloud AI connected', fallback:'AI fallback', local:'Local AI',
    cache:'AI response cached', demo:'Recorded demo', ready:'Cloud AI ready', unavailable:'AI unavailable',
  }[provider] || 'AI status unavailable'
  return <span role="status" title={status?.last_error || 'Last AI response'}
    style={{fontSize:11, whiteSpace:'nowrap', color:'var(--text-muted)'}}>
    <span style={{color}}>● </span>
    {label}
  </span>
}

export default function Nav({ ready, activePage, onNavigate, onToggleSidebar }) {
  const { theme, toggle } = useTheme()

  return (
    <nav className="app-nav" style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '12px 24px',
      background: 'var(--surface)',
      borderBottom: '1px solid var(--border)',
      position: 'sticky', top: 0, zIndex: 200,
      gap: 12, flexWrap: 'wrap',
    }}>
      {/* Logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <div style={{
          width: 28, height: 28,
          background: 'var(--accent)',
          borderRadius: 'var(--radius-sm)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 14, fontWeight: 700, color: '#fff',
          letterSpacing: '-0.02em',
        }}>K</div>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', letterSpacing: '-0.01em', lineHeight: 1.1 }}>
            Project Karma
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', letterSpacing: '1px', textTransform: 'uppercase' }}>
            Predictive Risk Intelligence
          </div>
        </div>
      </div>

      <AIStatus />
      {/* Tabs */}
      <div className="nav-tabs" style={{ display: 'flex', gap: 2 }}>
        {(ready ? PAGES : PAGES.slice(0, 1)).map((page, i) => (
          <button key={page} aria-current={activePage === page ? 'page' : undefined} onClick={() => onNavigate(page)} style={{
            padding: '6px 12px',
            fontSize: 12,
            fontWeight: 500,
            color: activePage === page ? 'var(--text)' : 'var(--text-muted)',
            background: activePage === page ? 'var(--surface-2)' : 'transparent',
            border: '1px solid transparent',
            borderBottom: activePage === page ? '1px solid var(--accent)' : '1px solid transparent',
            borderRadius: activePage === page ? 'var(--radius-sm) var(--radius-sm) 0 0' : 'var(--radius-sm)',
            cursor: 'pointer', fontFamily: 'inherit',
            transition: 'all .15s ease',
            whiteSpace: 'nowrap',
          }}>{PAGE_LABELS[i]}</button>
        ))}
      </div>

      {/* Right controls: theme + sidebar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <button onClick={toggle} title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} style={{
          padding: '6px 10px',
          fontSize: 13,
          color: 'var(--text-secondary)',
          background: 'transparent',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          cursor: 'pointer',
          fontFamily: 'inherit',
        }}>
          {theme === 'dark' ? '☾' : '☀'}
        </button>
        <button onClick={onToggleSidebar} title="Toggle sidebar" style={{
          padding: '6px 12px',
          fontSize: 12,
          fontWeight: 500,
          color: 'var(--text-secondary)',
          background: 'transparent',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-sm)',
          cursor: 'pointer',
          fontFamily: 'inherit',
        }}>
          Workspace
        </button>
      </div>
    </nav>
  )
}
