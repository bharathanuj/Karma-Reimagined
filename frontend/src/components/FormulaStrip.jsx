import React, { useState } from 'react'
import { useProject, DEFAULT_WEIGHTS } from '../ProjectContext.jsx'

const FACTOR_META = [
  { key: 'material',  label: 'Material'  },
  { key: 'safety',    label: 'Safety'    },
  { key: 'labour',    label: 'Labour'    },
  { key: 'rfi',       label: 'RFIs'      },
  { key: 'weather',   label: 'Weather'   },
  { key: 'equipment', label: 'Equipment' },
  { key: 'vendor',    label: 'Vendor'    },
]

export default function FormulaStrip() {
  const { weights, weightsSource, updateWeights, regenerateAIWeights, weightsLoading, hasData, computed } = useProject()
  const [editing, setEditing] = useState(false)

  const active = weights || DEFAULT_WEIGHTS
  const sum = FACTOR_META.reduce((s, f) => s + (active[f.key] || 0), 0)
  const balanced = Math.abs(sum - 100) < 0.5

  const sourceLabel = weightsSource === 'ai' ? 'AI-suggested' : weightsSource === 'manual' ? 'Manually edited' : 'Default'

  function handleWeightChange(key, value) {
    const num = Math.max(0, Math.min(60, Number(value) || 0))
    updateWeights({ [key]: num })
  }

  return (
    <div style={{
      background: 'var(--surface-2)',
      border: '1px solid var(--border)',
      borderRadius: 'var(--radius)',
      padding: '10px 16px',
      margin: '12px 24px 0',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: editing ? 12 : 0 }}>
        <span style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', letterSpacing: '1.3px', textTransform: 'uppercase' }}>
          PRI Formula · {computed?.formula_version || 'pri-v1'}
        </span>

        <span style={{ fontSize: 12, color: 'var(--text-secondary)', fontFamily: 'ui-monospace, SFMono-Regular, monospace', flex: 1, minWidth: 200 }}>
          <strong style={{ color: 'var(--text)' }}>PRI</strong> = {FACTOR_META.map((f, i) => (
            <span key={f.key}>
              {i > 0 && ' + '}({f.label}×{(active[f.key] / 100).toFixed(2)})
            </span>
          ))}
        </span>

        <span style={{
          fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 'var(--radius-sm)',
          textTransform: 'uppercase', letterSpacing: '0.5px',
          color: 'var(--text-muted)',
          background: 'var(--surface-3)',
          border: '1px solid var(--border)',
        }}>
          {sourceLabel}
        </span>

        {hasData && (
          <>
            <button onClick={regenerateAIWeights} disabled={weightsLoading} style={{
              fontSize: 11, fontWeight: 500, color: 'var(--text)',
              background: 'transparent',
              border: '1px solid var(--border-strong)',
              borderRadius: 'var(--radius-sm)', padding: '4px 10px',
              cursor: weightsLoading ? 'default' : 'pointer', whiteSpace: 'nowrap',
              opacity: weightsLoading ? 0.5 : 1,
            }}>
              {weightsLoading ? '…' : 'Re-ask AI'}
            </button>
            <button onClick={() => setEditing(!editing)} style={{
              fontSize: 11, fontWeight: 500, color: 'var(--accent)',
              background: 'transparent',
              border: '1px solid var(--accent-border)',
              borderRadius: 'var(--radius-sm)', padding: '4px 10px',
              cursor: 'pointer', whiteSpace: 'nowrap',
            }}>
              {editing ? 'Done' : 'Edit weights'}
            </button>
          </>
        )}
      </div>

      {editing && (
        <div className="animate-fade-in" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
          {FACTOR_META.map(f => (
            <div key={f.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ fontSize: 11, color: 'var(--text-secondary)', minWidth: 62 }}>{f.label}</span>
              <input
                type="number" min={0} max={60} value={active[f.key]}
                onChange={e => handleWeightChange(f.key, e.target.value)}
                style={{
                  width: 52, background: 'var(--surface)', border: '1px solid var(--border)',
                  color: 'var(--text)', fontSize: 12, padding: '3px 6px',
                  borderRadius: 'var(--radius-sm)', outline: 'none',
                }}
              />
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>%</span>
            </div>
          ))}
          <div style={{
            fontSize: 11, fontWeight: 600, marginLeft: 8,
            color: balanced ? 'var(--success)' : 'var(--warning)',
          }}>
            Sum: {sum.toFixed(1)}% {!balanced && '(should be 100%)'}
          </div>
        </div>
      )}
    </div>
  )
}
