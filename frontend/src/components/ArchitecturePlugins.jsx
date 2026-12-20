import React, { useState } from 'react'

const SILOS = [
  { id: 'sap', name: 'SAP ERP', category: 'Commercial & resources', fields: ['Vendors', 'Payments', 'Resource sheets'], formats: 'CSV / XLSX', purpose: 'vendors' },
  { id: 'primavera', name: 'Primavera P6', category: 'Planning & schedule', fields: ['Activities', 'Dependencies', 'Milestones'], formats: 'CSV / XLSX / PDF', purpose: 'schedule' },
  { id: 'bim', name: 'BIM', category: 'Design & quantities', fields: ['Work packages', 'Locations', 'Planned quantities'], formats: 'PDF / XLSX reports', purpose: 'dpr' },
  { id: 'iot', name: 'IoT Sensors', category: 'Site observations', fields: ['Equipment readings', 'Time-stamped observations', 'Supporting reports'], formats: 'CSV / PDF reports', purpose: 'site evidence' },
]
const DOMAINS = [
  { id: 'contracts', name: 'Contracts', category: 'Obligations & entitlement', fields: ['Clauses', 'Contractual dates', 'Reviewable exposures'] },
  { id: 'schedule', name: 'Schedule', category: 'Approved project plan', fields: ['Activities', 'Dependencies', 'Milestones'] },
  { id: 'evidence', name: 'Site Evidence', category: 'Verified field records', fields: ['Site updates', 'Proof files', 'Reviewer decisions'] },
  { id: 'vendors', name: 'Vendors', category: 'Work package ownership', fields: ['Contractors', 'Assignments', 'Resource reports'] },
]

export default function ArchitecturePlugins() {
  const [visible, setVisible] = useState(DOMAINS.map(s => s.id))
  const [domain, setDomain] = useState('contracts')
  const [selected, setSelected] = useState('sap')
  const plugin = SILOS.find(s => s.id === selected)
  const toggle = id => setVisible(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id])
  return <section className="architecture-plugins" aria-label="Architecture plugins">
    <div className="section-heading"><div><h2>Four connected project silos</h2>
      <p>KARMA currently operates as one project workspace with four linked record domains.</p></div>
      <button onClick={() => setVisible(DOMAINS.map(s => s.id))}>Show all four silos</button>
    </div>
    <div className="silo-controls">{DOMAINS.map(s => <button key={s.id} aria-pressed={visible.includes(s.id)}
      onClick={() => toggle(s.id)}>{visible.includes(s.id) ? 'Hide ' : 'Show '}{s.name}</button>)}</div>
    <div className="architecture-flow" role="figure" aria-label="Four silos connected to KARMA">
      <div className="silo-grid">{DOMAINS.filter(s => visible.includes(s.id)).map(s =>
        <button key={s.id} className={'silo-card' + (domain === s.id ? ' selected' : '')}
          onClick={() => setDomain(s.id)} aria-label={'Inspect ' + s.name + ' silo'}>
          <span>{s.category}</span><strong>{s.name}</strong><small>{s.fields.join(' · ')}</small>
        </button>)}</div>
      {!visible.length && <p>Choose a silo above to include it in the diagram.</p>}
      <div className="architecture-connector" />
      <div className="architecture-stage"><strong>Import, extract & approve</strong><span>Original files · source references · review history</span></div>
      <div className="architecture-connector" />
      <div className="architecture-stage architecture-core"><strong>KARMA activity register</strong><span>Schedule & PRI checks · evidence review · analyst & verifier</span></div>
      <div className="architecture-connector" />
      <div className="architecture-stage"><strong>Dashboard · Timeline · Decision · What-If</strong><span>Verified progress, exposures and recorded actions</span></div>
    </div>
    <h2 style={{marginTop:24}}>Plugin integration layer</h2>
    <p>KARMA exposes import and review interfaces for use alongside enterprise systems. Choose a plugin to view its data interface.</p>
    <div className="silo-controls">{SILOS.map(s => <button key={s.id} aria-pressed={selected === s.id}
      onClick={() => setSelected(s.id)}>{s.name}</button>)}</div>
    <div className="plugin-detail">
      <div><span className="eyebrow">Plugin specification</span><h3>{plugin.name}</h3>
        <p>{plugin.fields.join(', ')}</p></div>
      <dl><div><dt>Import formats</dt><dd>{plugin.formats}</dd></div>
        <div><dt>Review workflow</dt><dd>{plugin.purpose}</dd></div>
        <div><dt>Direct connector</dt><dd>Planned</dd></div></dl>
      <p>File imports use the existing upload and approval workflow. API connectors require the source system’s integration configuration.</p>
    </div>
    <p className="architecture-future">Future extensions · Drone monitoring · Digital twin</p>
  </section>
}
