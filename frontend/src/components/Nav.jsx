import React from 'react'
import { useTheme } from '../ThemeContext.jsx'

const PAGES = ['setup', 'dashboard', 'decision', 'timeline', 'intelligence', 'whatif', 'upload', 'architecture']
const PAGE_LABELS = ['Setup', 'Dashboard', 'Decision', 'Timeline', 'Intelligence', 'What-If', 'Upload', 'Architecture']

export default function Nav({ activePage, onNavigate, onToggleSidebar }) {
  const { theme, toggle } = useTheme()

  return (
    <nav style={{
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

      {/* Tabs */}
      <div style={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
        {PAGES.map((page, i) => (
          <button key={page} onClick={() => onNavigate(page)} style={{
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
          Companies
        </button>
      </div>
    </nav>
  )
}
