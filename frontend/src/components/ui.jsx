import React from 'react'

// ── Card ──────────────────────────────────────────────────────────────────────
export function Card({ children, style, className = '' }) {
  return (
    <div
      className={className}
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius-lg)',
        padding: '20px 22px',
        ...style,
      }}
    >
      {children}
    </div>
  )
}

// ── SectionTitle ──────────────────────────────────────────────────────────────
export function SectionTitle({ children, style }) {
  return (
    <div
      style={{
        fontSize: 11,
        fontWeight: 600,
        color: 'var(--text-muted)',
        letterSpacing: '1.5px',
        textTransform: 'uppercase',
        marginBottom: 14,
        ...style,
      }}
    >
      {children}
    </div>
  )
}

// ── PageHeader ────────────────────────────────────────────────────────────────
export function PageHeader({ title, subtitle }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <h1 style={{ marginBottom: 4 }}>{title}</h1>
      <p style={{ color: 'var(--text-muted)' }}>{subtitle}</p>
    </div>
  )
}

// ── Badge ─────────────────────────────────────────────────────────────────────
export function Badge({ children, color = 'var(--accent)', style }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 11,
        fontWeight: 600,
        padding: '3px 9px',
        borderRadius: 'var(--radius-sm)',
        background: 'color-mix(in srgb, ' + color + ' 14%, transparent)',
        border: '1px solid color-mix(in srgb, ' + color + ' 30%, transparent)',
        color,
        letterSpacing: '0.3px',
        textTransform: 'uppercase',
        ...style,
      }}
    >
      {children}
    </span>
  )
}

// ── PulseDot ──────────────────────────────────────────────────────────────────
export function PulseDot({ color = 'var(--accent)' }) {
  return (
    <span
      style={{
        display: 'inline-block',
        width: 7,
        height: 7,
        borderRadius: '50%',
        background: color,
        animation: 'pulse 1.2s infinite',
        flexShrink: 0,
      }}
    />
  )
}

// ── Spinner ───────────────────────────────────────────────────────────────────
export function Spinner({ size = 12 }) {
  return (
    <span
      style={{
        display: 'inline-block',
        width: size,
        height: size,
        border: '2px solid var(--border-strong)',
        borderTopColor: 'var(--accent)',
        borderRadius: '50%',
        animation: 'spin .7s linear infinite',
      }}
    />
  )
}

// ── Button ────────────────────────────────────────────────────────────────────
export function Button({ children, onClick, disabled, variant = 'primary', style, type }) {
  const variants = {
    primary: {
      background: 'var(--accent)',
      border: '1px solid var(--accent)',
      color: '#ffffff',
    },
    ghost: {
      background: 'transparent',
      border: '1px solid var(--border-strong)',
      color: 'var(--text)',
    },
    subtle: {
      background: 'var(--surface-2)',
      border: '1px solid var(--border)',
      color: 'var(--text-secondary)',
    },
    danger: {
      background: 'transparent',
      border: '1px solid var(--accent-border)',
      color: 'var(--accent)',
    },
  }

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        fontSize: 13,
        fontWeight: 500,
        padding: '9px 18px',
        borderRadius: 'var(--radius)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        fontFamily: 'inherit',
        transition: 'background 0.15s ease, transform 0.1s ease',
        letterSpacing: '0.01em',
        ...variants[variant],
        ...style,
      }}
      onMouseEnter={e => { if (!disabled) e.currentTarget.style.filter = 'brightness(1.1)' }}
      onMouseLeave={e => { e.currentTarget.style.filter = 'none' }}
    >
      {children}
    </button>
  )
}

// ── RiskBar ───────────────────────────────────────────────────────────────────
export function RiskBar({ label, value, color }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 8, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
        {label}
      </div>
      <div style={{ height: 4, background: 'var(--surface-3)', borderRadius: 2, marginBottom: 8 }}>
        <div
          style={{
            height: 4,
            borderRadius: 2,
            background: color || 'var(--accent)',
            width: `${value}%`,
            transition: 'width .5s ease',
          }}
        />
      </div>
      <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>
        {value}<span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 400 }}>%</span>
      </div>
    </div>
  )
}

// ── AIResponseBox ─────────────────────────────────────────────────────────────
export function AIResponseBox({ text, loading }) {
  if (!text && !loading) return null
  return (
    <div
      className="animate-fade-in"
      style={{
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        borderRadius: 'var(--radius)',
        padding: '14px 16px',
        fontSize: 13,
        color: 'var(--text-secondary)',
        lineHeight: 1.65,
        whiteSpace: 'pre-wrap',
        marginTop: 12,
        maxHeight: 280,
        overflowY: 'auto',
      }}
    >
      {loading ? (
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)' }}>
          <Spinner /> Generating analysis…
        </span>
      ) : text}
    </div>
  )
}

// ── TextInput ─────────────────────────────────────────────────────────────────
export function TextInput({ value, onChange, placeholder, style, type = 'text' }) {
  return (
    <input
      type={type}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      style={{
        width: '100%',
        background: 'var(--surface-2)',
        border: '1px solid var(--border)',
        color: 'var(--text)',
        fontSize: 14,
        padding: '9px 12px',
        borderRadius: 'var(--radius)',
        outline: 'none',
        fontFamily: 'inherit',
        transition: 'border-color 0.15s',
        ...style,
      }}
      onFocus={e => e.target.style.borderColor = 'var(--accent-border)'}
      onBlur={e => e.target.style.borderColor = 'var(--border)'}
    />
  )
}
