import React, { useEffect, useState } from 'react'
import { useWorkspace, workspaceRequest } from '../WorkspaceContext.jsx'
import { useProject, DEFAULT_FACTORS } from '../ProjectContext.jsx'
import ArchitecturePlugins from '../components/ArchitecturePlugins.jsx'
import '../workspace.css'

const fileUrl = (projectId, fileId) => '/api/projects/' + projectId + '/workspace/files/' + fileId
const sourceDefaults = { document_id: '', page: 1, excerpt: '' }
const clauseDefaults = {
  title: '', activity_code: '', obligation: 'milestone', deadline: null, notice_days: null,
  calendar_basis: 'unconfirmed', daily_rate: null, cap: null, qualifying_days: 0,
  currency: 'INR', clause_code: '', face_value: null, duration_months: null,
  trigger_basis: '', conditions: '', source: sourceDefaults,
}

function Form({ children, submit, label, disabled }) {
  return <form className="workspace-form" onSubmit={e => { e.preventDefault(); submit(new FormData(e.currentTarget), e.currentTarget) }}>
    {children}<button disabled={disabled} type="submit">{label}</button>
  </form>
}

function Field({ label, ...props }) {
  return <label>{label}<input {...props} /></label>
}

function ActivitySelect({ name = 'activity_id', required = true, defaultValue = '' }) {
  const { state } = useWorkspace()
  return <label>Activity<select aria-label="Activity" name={name} required={required} defaultValue={defaultValue}>
    <option value="">Select an activity</option>
    {state.activities.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
  </select></label>
}

export function WorkspaceFrame({ children }) {
  const { state, projectId, actor, setActor, error, busy, reload, run, command } = useWorkspace()
  const [reportDate, setReportDate] = useState(state?.status_date || '')
  useEffect(() => { setReportDate(state?.status_date || '') }, [state?.status_date])
  if (!projectId) return <div className="workspace"><p>Create or load a saved project using Workspace in the header.</p></div>
  if (!state) return <div className="workspace"><p>{error || 'Loading activity register…'}</p><button onClick={reload}>Reload</button></div>
  return <div className="workspace" aria-busy={busy}>
    <div className="workspace-toolbar">
      <label>Person recording this action<input value={actor} onChange={e => setActor(e.target.value)} placeholder="Your name" /></label>
      <span>Changes are recorded with your name.</span>
      <label>Reporting date<input type="date" value={reportDate} onChange={e => setReportDate(e.target.value)} /></label>
      <button onClick={() => run(() => command('status_date', { date: reportDate || null,
        note: reportDate ? 'Reporting snapshot selected by '+actor : 'Return to current calendar date' }))}>Apply reporting date</button>
      {state.status_date && <span className="reporting-date-label">Snapshot · {state.as_of_date}</span>}
      <button onClick={reload} disabled={busy}>Refresh</button>
    </div>
    {error && <p className="workspace-error" role="alert">{error}</p>}
    <fieldset disabled={busy} className="workspace-fields">{children}</fieldset>
  </div>
}

export function OperationalOverview({ onNavigate }) {
  const { state, projectId } = useWorkspace()
  const { computed, activeProject } = useProject()
  if (!projectId || !state?.activities.length) return null
  const upcoming = state.clauses.filter(c => c.deadline && c.deadline >= state.as_of_date &&
    Date.parse(c.deadline)-Date.parse(state.as_of_date) <= 30*86400000).sort((a,b) => a.deadline.localeCompare(b.deadline))
  return <section className="workspace workspace-overview">
    <div className="section-heading"><div><h1>{activeProject.name}</h1><p>Reporting date · {state.as_of_date}</p></div>
      <button onClick={() => onNavigate?.('site')}>Record site update</button></div>
    <div className="workspace-summary">
      {computed && <div><strong>{computed.pri}</strong><span>PRI risk index</span></div>}
      <div><strong>{state.summary.verified_percent}%</strong><span>Verified completion</span></div>
      <div><strong>{state.summary.reporting_coverage}%</strong><span>Current reporting coverage</span></div>
      <div><strong>{state.summary.overdue}</strong><span>Overdue or confirmed delayed</span></div>
      <div><strong>{state.claims.filter(c => c.status !== 'closed').length}</strong><span>Potential exposures for review</span></div>
    </div>
    <ScheduleChart onNavigate={onNavigate} />
    {upcoming.length > 0 && <section className="workspace-card"><h3>Obligations due within 30 days</h3>
      {upcoming.map(c => <p key={c.id}><button className="workspace-link" onClick={() => onNavigate?.('contracts')}>{c.title}</button> · {c.deadline}</p>)}
    </section>}
    <ActivityTable compact onNavigate={onNavigate} />
  </section>
}

function ScheduleChart({ onNavigate }) {
  const { state, setSelectedActivity } = useWorkspace()
  const dates = state.activities.flatMap(a => [a.original_start, a.original_finish, a.current_start, a.current_finish])
  const start = Math.min(...dates.map(d => Date.parse(d))) - 86400000
  const end = Math.max(...dates.map(d => Date.parse(d)), Date.parse(state.as_of_date)) + 86400000
  const span = Math.max(end - start, 86400000)
  const bar = (from, to) => ({
    left: Math.max(0, (Date.parse(from) - start) / span * 100) + '%',
    width: Math.max(1, (Date.parse(to) - Date.parse(from)) / span * 100) + '%',
  })
  return <div className="workspace-card">
    <h3>Approved schedule and original baseline</h3>
    <p>Grey bars show original dates. Coloured bars show current approved dates and evidence status.</p>
    {state.activities.map(a => <button key={a.id} className="schedule-row" onClick={() => { setSelectedActivity(a.id); onNavigate?.('tracker') }}
      title={a.name + ' · ' + a.status + ' · approved finish ' + a.current_finish}>
      <span>{a.code} · {a.name}</span><span className="schedule-track">
        <span className="schedule-baseline" style={bar(a.original_start, a.original_finish)} />
        <span className={'schedule-current schedule-' + a.color} style={bar(a.current_start, a.current_finish)} />
      </span></button>)}
    <p>{new Date(start).toISOString().slice(0, 10)} — {new Date(end).toISOString().slice(0, 10)}</p>
  </div>
}

function SourceLink({ source }) {
  const { state, projectId } = useWorkspace()
  const original = state.documents.find(d => d.id === source?.document_id)
  const doc = original && source.document_version && original.version !== source.document_version
    ? original.previous_versions?.find(d => d.version === source.document_version) : original
  if (!doc) return <span>Source needs review</span>
  return <details><summary>{doc.filename} · page/section {source.page}</summary>
    <blockquote>{source.excerpt}</blockquote>
    <p>Document version {doc.version}</p>
    <a href={fileUrl(projectId, source.document_id)}>Open retained original</a>
  </details>
}

function SourceFields({ value, change, purposes = null }) {
  const { state } = useWorkspace()
  const document = state.documents.find(d => d.id === value.document_id)
  const page = document?.pages.find(p => p.page === value.page)
  return <div className="workspace-card">
    <label>Source document<select value={value.document_id} onChange={e => change({ ...value, document_id: e.target.value, document_version: null })}>
      <option value="">Choose retained original</option>{state.documents.filter(d => !purposes || (d.purposes || [d.purpose]).some(p => purposes.includes(p))).map(d => <option key={d.id} value={d.id}>{d.filename}</option>)}
    </select></label>
    <label>Page or section<select value={value.page} onChange={e => change({ ...value, page: Number(e.target.value) })}>
      {(document?.pages || [{ page: 1 }]).map(p => <option key={p.page} value={p.page}>{p.page}</option>)}
    </select></label>
    {page && <details><summary>Read source and translation</summary><pre>{page.original}</pre><pre>{page.english}</pre></details>}
    <label>Exact supporting excerpt<textarea value={value.excerpt} onChange={e => change({ ...value, excerpt: e.target.value })} rows={3} /></label>
  </div>
}

function ClauseFields({ value, change }) {
  const { state } = useWorkspace()
  const text = (key, label, type = 'text') => <label key={key}>{label}<input type={type}
    value={value[key] ?? ''} onChange={e => change({ ...value, [key]: e.target.value || (type === 'date' ? null : '') })} /></label>
  const number = (key, label) => <label key={key}>{label}<input type="number" min="0" step="any"
    value={value[key] ?? ''} onChange={e => change({ ...value, [key]: e.target.value === '' ? null : Number(e.target.value) })} /></label>
  return <>
    <div className="workspace-form">{text('clause_code', 'Clause number')}{text('title', 'Clause or obligation name')}
      <label>Linked activity<select value={value.activity_code} onChange={e => change({ ...value, activity_code: e.target.value })}>
        <option value="">Project-wide obligation</option>
        {value.activity_code && !state.activities.some(a => a.code === value.activity_code) && <option value={value.activity_code}>{value.activity_code} · awaiting baseline</option>}
        {state.activities.map(a => <option key={a.id} value={a.code}>{a.code} · {a.name}</option>)}
      </select></label>
      <label>Obligation<select value={value.obligation} onChange={e => change({ ...value, obligation: e.target.value })}>
        {['milestone', 'guarantee', 'defects', 'other'].map(v => <option key={v}>{v}</option>)}</select></label>
      {text('deadline', 'Contractual deadline', 'date')}{number('notice_days', 'Notice period in days')}
      <label>Reviewed calendar<select value={value.calendar_basis} onChange={e => change({ ...value, calendar_basis: e.target.value })}>
        <option value="unconfirmed">Unconfirmed</option><option value="calendar_days">Calendar days</option></select></label>
      {number('daily_rate', 'Reviewed fixed amount per day')}{number('cap', 'Reviewed total cap')}
      {number('qualifying_days', 'Excluded days before amount applies')}{text('currency', 'Currency')}
      {number('face_value', 'Guarantee face value')}{number('duration_months', 'Obligation duration in months')}
      {text('trigger_basis', 'Trigger or validity basis')}{text('conditions', 'Qualifying conditions')}
    </div>
    <SourceFields value={value.source} change={source => change({ ...value, source })} />
    {value.supporting_sources?.map((source, i) => <div key={i}><h4>Supporting schedule reference</h4><SourceLink source={source} /></div>)}
  </>
}

function BaselineReview({ draft, setDraft }) {
  const changeActivity = (index, patch) => setDraft({
    ...draft, activities: draft.activities.map((a, i) => i === index ? { ...a, ...patch } : a),
  })
  return <>
    <div className="workspace-form">
      <label>Schedule name<input value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>Publication type<select value={draft.kind} onChange={e => setDraft({ ...draft, kind: e.target.value })}>
        <option value="original">Original baseline</option><option value="schedule_revision">Approved schedule revision</option></select></label>
    </div>
    {draft.activities.map((a, index) => <details key={index} open={draft.activities.length === 1}>
      <summary>{a.code || 'New activity'} · {a.name}</summary>
      <div className="workspace-form">
        {[['code', 'Activity code'], ['name', 'Activity name'], ['planned_start', 'Planned start', 'date'], ['planned_finish', 'Planned finish', 'date'],
          ['milestone_code', 'Contract milestone code'], ['vendor_code', 'Planned vendor code'],
          ['unit', 'Quantity unit'], ['location', 'Location']].map(([key, label, type]) =>
          <label key={key}>{label}<input type={type || 'text'} value={a[key] || ''} onChange={e => changeActivity(index, { [key]: e.target.value })} /></label>)}
        <label>Predecessor activity codes<input value={a.dependencies.join(', ')} onChange={e => changeActivity(index, {
          dependencies: e.target.value.split(',').map(v => v.trim()).filter(Boolean),
        })} /></label>
        <label>Approved progress weight<input type="number" min="0.01" step="any" value={a.weight} onChange={e => changeActivity(index, { weight: Number(e.target.value) })} /></label>
        <label>Planned quantity<input type="number" min="0.01" step="any" value={a.quantity ?? ''} onChange={e => changeActivity(index, { quantity: e.target.value === '' ? null : Number(e.target.value) })} /></label>
        <label>Milestone<input type="checkbox" checked={a.milestone} onChange={e => changeActivity(index, { milestone: e.target.checked })} /></label>
      </div>
      <SourceFields value={a.source} change={source => changeActivity(index, { source })} />
      {a.scope_sources?.map((source, i) => <div key={i}><h4>DPR scope reference</h4><SourceLink source={source} /></div>)}
      <button onClick={() => setDraft({ ...draft, activities: draft.activities.filter((_, i) => i !== index) })}>Remove draft activity</button>
    </details>)}
    <button onClick={() => setDraft({ ...draft, activities: [...draft.activities, {
      code: '', name: '', planned_start: '', planned_finish: '', dependencies: [], milestone: false,
      weight: 1, quantity: null, unit: '', location: '', source: { ...sourceDefaults },
    }] })}>Add activity from reviewed source</button>
    {draft.clauses.map((clause, index) => <details key={index}><summary>{clause.title || 'Draft clause'}</summary>
      <ClauseFields value={clause} change={next => setDraft({ ...draft, clauses: draft.clauses.map((c, i) => i === index ? next : c) })} />
      <button onClick={() => setDraft({ ...draft, clauses: draft.clauses.filter((_, i) => i !== index) })}>Remove draft clause</button>
    </details>)}
    <button onClick={() => setDraft({ ...draft, clauses: [...draft.clauses, { ...clauseDefaults, source: { ...sourceDefaults } }] })}>Add clause from reviewed source</button>
    <label>Approval note and resolution of discrepancies<textarea rows={3} value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} /></label>
  </>
}

function ActivityTable({ compact = false, onNavigate }) {
  const { state, projectId, selectedActivity: selected, setSelectedActivity: setSelected } = useWorkspace()
  return <><div className="workspace-table"><table><thead><tr>
    <th>Activity</th><th>Original baseline</th><th>Approved schedule</th><th>Contract deadline</th>
    <th>Actual completion</th><th>Vendor</th><th>Verified</th><th>Status</th>
  </tr></thead><tbody>{state.activities.map(a => {
    const assignment = state.vendors.find(v => v.id === a.vendor_id)
    const clauses = state.clauses.filter(c => c.activity_code === a.code)
    const deadlines = [...new Set(clauses.map(c => c.deadline).filter(Boolean))].sort()
    return <tr key={a.id}>
      <td><button className="workspace-link" onClick={() => { setSelected(a.id); onNavigate?.('tracker') }}>{a.code} · {a.name}</button>{a.milestone && <small>Milestone {a.milestone_code}</small>}</td>
      <td>{a.original_start}<br />{a.original_finish}</td>
      <td>{a.current_start}<br />{a.current_finish}</td>
      <td>{deadlines.length ? deadlines.map(deadline => <div key={deadline}>{deadline}
        {deadline !== a.current_finish && <small className="workspace-error">Differs from approved schedule</small>}
      </div>) : <span className="muted-text">No dated clause</span>}</td>
      <td>{a.actual_finish || 'Unverified'}</td><td>{assignment?.name || 'Vendor unassigned'}</td>
      <td>{a.progress}%</td><td><span className={'activity-status status-' + a.color}>{a.status}</span></td>
    </tr>
  })}</tbody></table></div>
    {!compact && selected && (() => {
      const a = state.activities.find(item => item.id === selected)
      if (!a) return null
      const updates = state.updates.filter(u => u.activity_id === a.id)
      return <section className="workspace-card">
        <h3>{a.code} · {a.name}</h3><SourceLink source={a.source} />
        <p>Predecessors {a.dependencies.join(', ') || 'None recorded'} · {a.location || 'Location unspecified'}</p>
        {state.clauses.filter(c => c.activity_code === a.code).map(c => <div key={c.id}><h4>{c.title}</h4><SourceLink source={c.source} /></div>)}
        {updates.map(u => <div key={u.id}><p>{u.work_date} · {u.progress}% reported by {u.submitter}</p>
          {u.file_ids.map(id => <a key={id} href={fileUrl(projectId, id)}>Open proof {id.slice(0, 8)} </a>)}</div>)}
      </section>
    })()}
  </>
}

export function BaselineSetup() {
  const { projectId, state, jobs, run, command, reload, busy } = useWorkspace()
  const [editor, setEditor] = useState({ name: 'Baseline 1', kind: 'original', activities: [], clauses: [], note: '' })
  const [message, setMessage] = useState('')
  if (!projectId) return null

  function collectDrafts() {
    const result = { name: state.schedules.length ? 'Schedule revision' : 'Baseline 1',
      kind: state.schedules.length ? 'schedule_revision' : 'original', activities: [], clauses: [], note: '' }
    const currentJobs = [...new Map(jobs.filter(j => j.status === 'completed').map(j => [j.file_id+'-'+j.purpose, j])).values()]
    const scopes = currentJobs.filter(j => j.purpose === 'dpr').flatMap(j => (j.result.scope_items || []).map(record => ({
      ...record, source: { ...record.source, document_version: record.source.document_version || j.id },
    })))
    for (const job of currentJobs) {
      const versioned = record => ({ ...record, source: { ...record.source,
        document_version: record.source.document_version || job.id } })
      if (job.purpose === 'schedule') result.activities.push(...job.result.activities.map(versioned))
      if (job.purpose === 'contract' && !state.schedules.length) result.clauses.push(...job.result.clauses.map(versioned))
    }
    let unmatched = 0
    let conflicts = 0
    for (const scope of scopes) {
      const activity = result.activities.find(a => a.code === scope.code)
      if (!activity) { unmatched += 1; continue }
      if (activity.quantity != null && scope.quantity != null && activity.quantity !== scope.quantity) conflicts += 1
      if (activity.quantity == null && scope.quantity != null) {
        activity.quantity = scope.quantity
        activity.unit = scope.unit
      }
      if (!activity.location) activity.location = scope.location
      activity.scope_sources = [...(activity.scope_sources || []), scope.source]
    }
    setEditor(result)
    setMessage('Drafts collected. ' + unmatched + ' DPR items need an activity match. ' + conflicts + ' quantity conflicts need review.')
  }
  return <WorkspaceFrame><section className="workspace-card">
    <h2>Approve the project baseline</h2>
    <p>Retain the schedule, contract or MCA, and DPR. Review draft dates, dependencies and source excerpts before publication.</p>
    <div className="document-upload-grid">
      {!state?.schedules.length && <><SourceImport purpose="schedule" title="Approved base schedule" description="Upload planned activities, dates, dependencies and milestones. PDF, spreadsheet or CSV export." />
      <SourceImport purpose="contract" title="Contract or MCA" description="Upload the signed contract, concession agreement and its obligations." /></>}
      <SourceImport purpose="dpr" title="Detailed project report" description="Upload the DPR containing work scope, locations, quantities and technical details." />
    </div>
    <p role="status">{message}</p>
    {jobs.map(j => <details key={j.id}><summary>{j.purpose} · {j.status} · {j.progress}% · attempt {j.attempts}</summary>
      {j.error && <p role="alert">{j.error}</p>}
      {j.result.ambiguities?.map((a, i) => <p key={i} className="workspace-error">{a}</p>)}
      {j.status === 'failed' && <button onClick={() => run(async () => { await workspaceRequest(projectId, '/jobs/' + j.id + '/retry', { method: 'POST' }); await reload() })}>Retry saved original</button>}
      {j.status === 'completed' && <p>{j.result.activities?.length || 0} activities · {j.result.clauses?.length || 0} clauses · {j.result.scope_items?.length || 0} scope items. Collect drafts below to review their fields.</p>}
    </details>)}
    <h3>Source register</h3>
    {state?.documents.map(d => <details key={d.id}><summary>{d.filename} · {d.purpose}</summary>
      <p>Version {d.version} · <a href={fileUrl(projectId, d.id)}>Download original</a></p>
      {d.pages.map(p => <div key={p.page}><h4>Page / section {p.page} · {p.language}</h4>
        <pre>{p.original}</pre><h4>English</h4><pre>{p.english}</pre></div>)}
    </details>)}
    <h3>Review and publish</h3>
    <p>Edit the draft records below to resolve duplicate activity codes, missing dependencies, conflicting dates and source references. Add a review note. Schedule revisions preserve original and contractual dates.</p>
    <button onClick={collectDrafts}>Collect extraction drafts</button>
    {state?.schedules.length > 0 && <button onClick={() => {
      const latest = state.schedules[state.schedules.length - 1]
      setEditor({
        name: 'Schedule revision', kind: 'schedule_revision', note: '', clauses: [],
        activities: latest.activities.map(({ id, ...activity }) => activity),
      })
    }}>Start from current approved schedule</button>}
    <BaselineReview draft={editor} setDraft={setEditor} />
    {!editor.activities.length && <p>Collect the extracted schedule activities or add an activity from a reviewed source.</p>}
    {!editor.note.trim() && <p>Enter an approval note before publishing.</p>}
    <button disabled={busy || !editor.activities.length || !editor.note.trim()} onClick={() => run(async () => { await command('baseline', { ...editor, note: editor.note.trim() }); setMessage('Reviewed baseline published.') })}>Publish reviewed baseline</button>
    {state?.schedules.map(s => <details key={s.id}><summary>{s.name} · approved by {s.actor} · {s.approved_at}</summary>
      <p>{s.note}</p><pre>{JSON.stringify(s.activities, null, 2)}</pre></details>)}
  </section></WorkspaceFrame>
}

export function Tracker({ onNavigate }) {
  return <WorkspaceFrame><h2>Activity Tracker</h2>
    <SourceImport purpose="schedule" title="Schedule & tracker import" description="Upload an approved base schedule or revised programme. Vendor resource trackers belong in Vendors." />
    <button onClick={() => onNavigate('setup')}>Review and publish schedule in Setup</button>
    <ActivityTable /></WorkspaceFrame>
}

function SourceImport({ purpose, title, description }) {
  const { projectId, state, jobs, run, reload } = useWorkspace()
  const [method, setMethod] = useState('hybrid')
  return <section className="workspace-card"><h3>{title}</h3>
    {description && <p>{description}</p>}
    <Form label="Import source document" submit={f => run(async () => {
      const body = new FormData()
      body.append('file', f.get('source_file'))
      const file = await workspaceRequest(projectId, '/files', { method: 'POST', body })
      await workspaceRequest(projectId, '/jobs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file_id: file.id, purpose, method }) })
      await reload()
    })}>
      <Field label={title + ' file'} type="file" name="source_file" accept=".pdf,.docx,.xlsx,.csv,.txt" required />
      <label>Extraction method<select value={method} onChange={e => setMethod(e.target.value)}><option value="hybrid">Hybrid</option><option value="direct">Direct PDF</option></select></label>
    </Form>
    {jobs.filter(j => j.purpose === purpose).map(j => <p key={j.id} role="status">{state.documents.find(d => d.id === j.file_id)?.filename || 'Source import'} · {j.status} · {j.progress}% {j.error}
      {j.status === 'completed' && <span> · Review the extracted drafts before applying changes.</span>}
      {j.status === 'failed' && <button onClick={() => run(async () => {
        await workspaceRequest(projectId, '/jobs/'+j.id+'/retry', { method:'POST' }); await reload()
      })}>Retry import</button>}
    </p>)}
  </section>
}

export function Vendors() {
  const { state, command, run, jobs } = useWorkspace()
  if (!state) return <WorkspaceFrame />
  return <WorkspaceFrame><h2>Vendors and activity ownership</h2>
    <SourceImport purpose="vendors" title="Vendor & progress tracker" description="Upload vendor lists, subcontractor assignments, progress trackers or monthly resource sheets. Review suggested owners before assigning work." />
    <Form label="Add vendor" submit={(f, element) => run(async () => { await command('vendor', { name: f.get('name') }); element.reset() })}>
      <Field label="Vendor or subcontractor name" name="name" required />
    </Form>
    {jobs.filter(j => j.status === 'completed' && j.purpose === 'vendors').map(j => <div key={j.id}>
      <p>Imported vendors · review against the source</p>{(j.result.vendor_records?.length ? j.result.vendor_records : (j.result.vendors || []).map(name => ({name}))).map((vendor, i) =>
        <div className="workspace-card" key={i}><p>{vendor.code} {vendor.name}</p>{vendor.source && <SourceLink source={vendor.source} />}
          <button onClick={() => run(() => command('vendor', vendor))}>Approve {vendor.code || vendor.name}</button></div>)}
      {j.result.assignments?.map((assignment, i) => {
        const activity = state.activities.find(a => a.code === assignment.activity_code)
        const vendor = state.vendors.find(v => v.code === assignment.vendor_code)
        return <div key={i}><p>{assignment.activity_code} → {assignment.vendor_code}</p>
          <button disabled={!activity || !vendor} onClick={() => run(() => command('assign', {
            activity_id: activity.id, vendor_id: vendor.id, source: assignment.source,
          }))}>Approve assignment</button></div>
      })}
    </div>)}
    <Form label="Record assignment" submit={f => run(() => command('assign', Object.fromEntries(f)))}>
      <ActivitySelect /><label>Vendor<select aria-label="Vendor" name="vendor_id" required><option value="">Select</option>
        {state.vendors.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</select></label>
    </Form>
    {state.vendors.map(v => <section className="workspace-card" key={v.id}><h3>{v.name}</h3>
      {state.activities.filter(a => a.vendor_id === v.id).map(a => <p key={a.id}>{a.code} · {a.name} · {a.progress}% · {a.status}</p>)}
    </section>)}
    <details><summary>Assignment history</summary>{state.assignments.map(a =>
      <p key={a.id}>{state.activities.find(x => x.id === a.activity_id)?.code} → {state.vendors.find(v => v.id === a.vendor_id)?.name} · {a.actor} · {a.assigned_at}</p>)}</details>
  </WorkspaceFrame>
}

function ReviewForm({ submission }) {
  const { command, run, projectId } = useWorkspace()
  return <Form label="Record evidence review" submit={f => run(() => command('review', {
    update_id: submission.id, decision: f.get('decision'), note: f.get('note'),
    attachments: submission.file_ids.map(file_id => ({
      file_id, decision: f.get(file_id), note: f.get(file_id + '-note') || '',
    })),
  }))}>
    {submission.file_ids.map(id => <div key={id}><a href={fileUrl(projectId, id)}>Open original proof</a>
      <label>Attachment decision<select name={id}><option value="accept">Accept</option><option value="flag">Flag</option><option value="correction">Request correction</option></select></label>
      <Field label="Attachment review note" name={id + '-note'} />
    </div>)}
    <label>Submission decision<select name="decision"><option value="accept">Accept progress</option>
      <option value="delay">Confirm delay</option><option value="correction">Request correction</option></select></label>
    <Field label="Review rationale" name="note" required />
  </Form>
}

function AmendmentReview({ clause }) {
  const { command, run } = useWorkspace()
  const [source, setSource] = useState({ ...sourceDefaults })
  return <Form label="Approve contractual change" submit={f => run(() => command('amendment', {
    id: clause.id, deadline: f.get('deadline'), note: f.get('note'), source,
  }))}>
    <Field label="Approved new deadline" name="deadline" type="date" required />
    <SourceFields value={source} change={setSource} purposes={['amendment','contract']} />
    <Field label="Approval rationale" name="note" required />
  </Form>
}

export function SiteUpdates() {
  const { projectId, state, jobs, run, command, reload } = useWorkspace()
  const [duplicateMessage, setDuplicateMessage] = useState('')
  const [prepared, setPrepared] = useState(null)
  if (!state) return <WorkspaceFrame />
  async function submit(f, form) {
    const result = await run(async () => {
      const file_ids = prepared ? [prepared.source.document_id] : []
      let duplicates = 0
      for (const file of f.getAll('files')) {
        if (!file.size) continue
        const body = new FormData()
        body.append('file', file)
        const saved = await workspaceRequest(projectId, '/files', { method: 'POST', body })
        file_ids.push(saved.id)
        if (saved.duplicate) duplicates += 1
      }
      const updated = await command('site_update', {
        activity_id: f.get('activity_id'), work_date: f.get('work_date'), progress: Number(f.get('progress')),
        quantity: f.get('quantity') ? Number(f.get('quantity')) : null, note: f.get('note'),
        corrects_update_id: f.get('corrects_update_id') || null, file_ids: [...new Set(file_ids)],
        source_reference: prepared?.source || null,
      })
      setDuplicateMessage(updated.updates.length === state.updates.length ? 'This identical site update is already recorded.' :
        duplicates ? duplicates + ' duplicate attachment(s) reused from retained originals.' : 'Site update recorded for review.')
      form.reset()
      setPrepared(null)
      return updated
    })
    if (!result) await reload()
  }
  return <WorkspaceFrame><h2>Site Updates</h2>
    <SourceImport purpose="site" title="Site report & evidence log" description="Upload daily reports, inspection records or evidence logs to prepare progress submissions. Attach site photos in the proof field of a submission." />
    {jobs.filter(j => j.status === 'completed' && j.purpose === 'site').flatMap(j =>
      (j.result.progress_records || []).map((record, i) => {
        const activity = state.activities.find(a => a.code === record.activity_code)
        return <section className="workspace-card" key={j.id+'-'+i}><h3>{record.activity_code} · imported observation</h3>
          <p>{record.work_date || 'Date needs review'} · {record.progress ?? 'Unspecified'}% · {record.reported_status}</p>
          <SourceLink source={record.source} />
          <button onClick={() => setPrepared({ ...record, activity_id: activity?.id || '' })}>Prepare site submission</button>
        </section>
      }))}
    <Form label="Set reporting interval" submit={f => run(() => command('reporting', { days: Number(f.get('days')) }))}>
      <label>Expected reports<select name="days" defaultValue={state.reporting_days}><option value="1">Daily</option><option value="7">Weekly</option><option value="30">Monthly</option></select></label>
    </Form>
    {prepared && <p role="status">Prepared from retained source evidence. Review its fields before submitting.</p>}
    <Form key={prepared ? prepared.activity_code+'-'+prepared.work_date : 'new'} label="Submit evidence for review" submit={submit}>
      <ActivitySelect defaultValue={prepared?.activity_id} /><Field label="Work date" type="date" name="work_date" max={state.as_of_date} defaultValue={prepared?.work_date} required />
      <Field label="Reported cumulative completion %" type="number" name="progress" min="0" max="100" step="0.1" defaultValue={prepared?.progress} required />
      <Field label="Reported cumulative quantity (activity unit)" type="number" name="quantity" min="0" step="any" defaultValue={prepared?.quantity ?? ''} />
      <Field label="Site report" name="note" defaultValue={prepared?.reported_status} required /><Field label="Proof files" name="files" type="file" multiple required={!prepared} accept=".jpg,.jpeg,.png,.pdf,.docx,.xlsx,.csv,.txt" />
      <label>Correction of<select name="corrects_update_id"><option value="">New submission</option>
        {state.updates.map(u => <option key={u.id} value={u.id}>{u.work_date} · {u.note.slice(0, 60)}</option>)}</select></label>
    </Form>
    <p role="status">{duplicateMessage}</p>
    {[...state.updates].reverse().map(u => {
      const activity = state.activities.find(a => a.id === u.activity_id)
      const reviews = state.reviews.filter(r => r.update_id === u.id)
      return <section className="workspace-card" key={u.id}>
        <h3>{activity?.code} · {u.work_date} · {u.progress}% reported</h3>
        <p>{u.note}</p><p>Submitted by {u.submitter} · uploaded {u.uploaded_at} · {u.attachment_count} attachment(s)</p>
        {u.reused_file_ids?.length > 0 && <p className="workspace-error">This submission reuses evidence from an earlier update. Check its relevance.</p>}
        {u.quantity_progress_mismatch && <p className="workspace-error">Reported quantity and completion percentage differ. Reviewer confirmation needed.</p>}
        {u.corrects_update_id && <p>Correction of {u.corrects_update_id}</p>}
        {reviews.map(r => <div key={r.id}><p>{r.decision} · {r.reviewer} · {r.reviewed_at}</p>
          <p>{r.note}</p>{r.attachments.map(a => <p key={a.file_id}><a href={fileUrl(projectId, a.file_id)}>Open proof</a> · {a.decision} · {a.note}</p>)}</div>)}
        {!reviews.length && <ReviewForm submission={u} />}
      </section>
    })}
  </WorkspaceFrame>
}

export function Contracts({ onNavigate }) {
  const { state, projectId, command, run, jobs } = useWorkspace()
  const [clause, setClause] = useState({ ...clauseDefaults, source: { ...sourceDefaults } })
  const [editingClause, setEditingClause] = useState(false)
  if (!state) return <WorkspaceFrame />
  return <WorkspaceFrame><h2>Contracts & Claims</h2>
    <div className="document-upload-grid">
      <SourceImport purpose="contract" title="Contract or MCA" description="Upload the signed contract or MCA. Extracted clauses, obligations and amounts stay in review until approved." />
      <SourceImport purpose="amendment" title="Extension or contract amendment" description="Upload an approved extension, variation or amendment. Apply its reviewed deadline change to the relevant clause below." />
    </div>
    {!state.schedules.length && <p>Publish the project baseline before approving activity-to-clause mappings. <button onClick={() => onNavigate('setup')}>Open baseline review</button></p>}
    {jobs.filter(j => j.status === 'completed' && j.purpose === 'contract').map(j => ({
      ...j, pending: j.result.clauses.filter(draft => !state.clauses.some(approved =>
        approved.clause_code === draft.clause_code && (approved.source.document_id === draft.source.document_id ||
          approved.history.some(version => version.source.document_id === draft.source.document_id)))),
    })).filter(j => j.pending.length > 0).map(j =>
      <section className="workspace-card" key={j.id}><h3>Extracted clauses awaiting review</h3>
        {j.pending.map((draft, i) => <div key={i} className="extracted-clause-row"><span>{draft.clause_code} · {draft.title}</span>
          <button onClick={() => { setClause({ ...clauseDefaults, ...draft }); setEditingClause(true) }}>Review clause {draft.clause_code || i+1}</button></div>)}
      </section>)}
    <p>Review source excerpts, clause mapping and calendar inputs before recording obligations. Exposures remain subject to review.</p>
    <details open={editingClause} onToggle={e => setEditingClause(e.currentTarget.open)}><summary>Review clause or obligation</summary>
      <p>Choose the linked activity and check the clause against its original page before approving.</p>
      <ClauseFields value={clause} change={setClause} />
      <button disabled={!state.schedules.length} onClick={() => run(() => command('clause', clause))}>Approve clause</button>
    </details>
    {state.clauses.map(c => <section className="workspace-card" key={c.id}><h3>{c.clause_code && 'Clause '+c.clause_code+' · '}{c.title}</h3>
      <p>{c.activity_code || c.obligation} · {c.deadline ? 'contractual deadline '+c.deadline : c.trigger_basis ? 'Trigger-based obligation' : 'No fixed deadline entered'} · revision {c.revision}</p>
      <SourceLink source={c.source} />
      <p>Reviewed by {c.reviewer}</p>
      {(c.daily_rate != null || c.cap != null) && <p>{c.calendar_basis} · daily rate {c.daily_rate ?? 'Requires review'} · cap {c.cap ?? 'Requires review'}</p>}
      {c.notice_days != null && <p>Notice period · {c.notice_days} {c.calendar_basis === 'calendar_days' ? 'calendar days' : 'days, calendar to be confirmed'}</p>}
      {c.face_value != null && <p>Guarantee value · {c.currency} {c.face_value.toLocaleString()}</p>}
      {c.duration_months != null && <p>Duration · {c.duration_months} months · {c.trigger_basis || 'Trigger requires review'}</p>}
      {c.conditions && <p>Conditions · {c.conditions}</p>}
      <details><summary>Record an approved contractual amendment</summary>
        <AmendmentReview key={c.id+'-'+c.revision} clause={c} />
        {c.history.map(h => <p key={h.revision}>Revision {h.revision} · {h.deadline} · {h.reviewer}</p>)}
      </details>
    </section>)}
    {state.claims.map(c => <section className="workspace-card" key={c.id}><h3>Potential exposure · {state.clauses.find(x => x.id === c.clause_id)?.clause_code} · {state.clauses.find(x => x.id === c.clause_id)?.title}</h3>
      <p>{c.status} · {c.evidence_state} · trigger {c.trigger_date} · {c.deviation_days} qualifying day(s)</p>
      <p data-indicative-amount={c.indicative_amount ?? undefined}>Notice due {c.notice_due || 'Calendar or notice period needs review'} · indicative amount {c.indicative_amount === null ? 'Insufficient verified inputs' : c.currency + ' ' + c.indicative_amount.toLocaleString()}</p>
      <p>Assessed through {c.assessed_through || state.as_of_date}. Responsibility and entitlement remain subject to contract review.</p>
      {!c.period_confirmed && !c.trigger_resolved && <p>Delay period awaits evidence review. Amount remains unassessed.</p>}
      {c.trigger_resolved && <p>The triggering condition has been resolved. Review the earlier exposure and record a decision.</p>}
      <Form label="Record claim review" submit={f => run(() => command('claim', { id: c.id, ...Object.fromEntries(f) }))}>
        <label>Action<select name="status" defaultValue={c.status}>{['review', 'pursue', 'respond', 'closed'].map(s => <option key={s}>{s}</option>)}</select></label>
        <Field label="Owner" name="owner" defaultValue={c.owner} required />
        <Field label="Action due" name="action_due" type="date" defaultValue={c.action_due || ''} />
        <Field label="Rationale and outstanding questions" name="note" required />
      </Form>
      <a href={'/api/projects/' + projectId + '/workspace/claims/' + c.id + '/export'}>Download claim review pack</a>
    </section>)}
  </WorkspaceFrame>
}

export function ScheduleScenarios() {
  const { state, command, run } = useWorkspace()
  if (!state?.activities.length) return null
  return <WorkspaceFrame><h2>Schedule What-If</h2>
    <Form label="Save separate scenario" submit={f => run(() => command('scenario', Object.fromEntries(f)))}>
      <Field label="Scenario name" name="name" required /><ActivitySelect />
      <Field label="Scenario forecast finish" name="forecast_finish" type="date" required />
      <Field label="Recovery plan or vendor assumption" name="note" required />
    </Form>
    {[...state.scenarios].reverse().map(s => <section className="workspace-card" key={s.id}>
      <h3>{s.name}</h3><p>{s.approved_finish} → {s.forecast_finish} · {s.deviation_days} day(s) variance</p>
      <p>{s.note}</p><p>{s.downstream.length} downstream activities shift. Scenario saved by {s.actor}.</p>
      <p>{s.assumption}</p>
      <div className="workspace-table"><table><thead><tr><th>Activity</th><th>Approved finish</th><th>Scenario finish</th><th>Variance days</th></tr></thead>
        <tbody>{s.comparison?.map(a => <tr key={a.activity_id}><td>{a.code}</td><td>{a.approved_finish}</td><td>{a.forecast_finish}</td><td>{a.variance_days}</td></tr>)}</tbody></table></div>
    </section>)}
  </WorkspaceFrame>
}

export function OperationalDecision() {
  const { state } = useWorkspace()
  if (!state?.activities.length) return null
  return <WorkspaceFrame><h2>Evidence and actions</h2>
    {state.activities.filter(a => a.color === 'red' || a.color === 'amber' || !a.vendor_id).map(a =>
      <section key={a.id} className="workspace-card"><h3>{a.code} · {a.name}</h3>
        <p>{a.status} · approved finish {a.current_finish} · responsible party {state.vendors.find(v => v.id === a.vendor_id)?.name || 'Unassigned'}</p><SourceLink source={a.source} />
        <p>{!a.vendor_id ? 'Assign a responsible vendor. ' : ''}{a.color === 'red' ? 'Review site evidence and linked contractual obligations.' : 'Submit or review the expected progress report.'}</p>
      </section>)}
    {state.claims.filter(c => c.status !== 'closed').map(c => <section key={c.id} className="workspace-card">
      <h3>{state.clauses.find(x => x.id === c.clause_id)?.title}</h3>
      <p>Owner {c.owner || 'Unassigned'} · action due {c.action_due || 'Needs review'} · notice due {c.notice_due || 'Unconfirmed'}</p>
      <p>{c.note || 'Open Contracts & Claims to record the review and next action.'}</p>
    </section>)}
  </WorkspaceFrame>
}

export function WorkspaceArchitecture() {
  return <div className="workspace"><h1>System architecture</h1>
    <ArchitecturePlugins />
    <h2>Project records and approvals</h2>
    <section className="workspace-card"><h3>Establish the approved baseline</h3>
      <p>Schedule, contract and DPR → retained originals → extracted drafts and source excerpts → reviewer approval → activity register.</p></section>
    <section className="workspace-card"><h3>Verify site progress</h3>
      <p>Activity and vendor → dated site update and proofs → individual attachment review → verified progress in Dashboard, Tracker and Timeline.</p></section>
    <section className="workspace-card"><h3>Review obligations and exposures</h3>
      <p>Reviewed clause and contractual deadline → deadline and evidence checks → one potential exposure → assigned action and downloadable review pack.</p></section>
    <section className="workspace-card"><h3>Compare actions</h3>
      <p>Decision collects evidence gaps and assigned reviews. What-If keeps alternative dates in saved scenarios. Timeline analysis and verification use the approved activity records.</p></section>
    <p>Named actions are retained in this local prototype. Shared access requires authenticated project roles.</p>
  </div>
}

export function RiskHistory() {
  const { projectId } = useWorkspace()
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState([])
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open || !projectId) return
    let cancelled = false
    workspaceRequest(projectId, '/risk-history').then(rows => {
      if (!cancelled) { setHistory(rows); setError('') }
    }).catch(err => { if (!cancelled) setError(err.message) })
    return () => { cancelled = true }
  }, [open, projectId])
  if (!projectId) return null
  return <details className="workspace" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Saved PRI calculations and evidence notes</summary>
    {error && <p role="alert">{error}</p>}
    {history.map(row => <details key={row.id}><summary>{row.created_at} · {row.formula_version} · PRI {row.snapshot.pri}</summary>
      {[...new Set(Object.values(row.snapshot.factor_insights || {}).map(item => item.source_file_id).filter(Boolean))].map(fileId =>
        <p key={fileId}><a href={fileUrl(projectId, fileId)}>Open original risk document</a></p>)}
      <pre>{JSON.stringify(row.snapshot, null, 2)}</pre></details>)}
    {history.length === 0 && <p>Save a risk calculation to create its versioned snapshot.</p>}
  </details>
}

export function RiskEvidence() {
  const { state, actor, run } = useWorkspace()
  const { attachFactorEvidence } = useProject()
  const [factor, setFactor] = useState('material_delay_days')
  const [reference, setReference] = useState({ ...sourceDefaults })
  if (!state?.documents.length) return null
  return <div className="workspace"><details><summary>Link a risk factor to retained source evidence</summary>
    <label>Risk factor<select value={factor} onChange={e => setFactor(e.target.value)}>
      {Object.keys(DEFAULT_FACTORS).map(key => <option key={key} value={key}>{key.replaceAll('_', ' ')}</option>)}
    </select></label>
    <SourceFields value={reference} change={setReference} />
    <button onClick={() => run(async () => {
      const document = state.documents.find(d => d.id === reference.document_id)
      if (!actor.trim()) throw new Error('Enter the person linking this evidence.')
      if (!document?.pages.some(p => p.page === reference.page && reference.excerpt && p.original.includes(reference.excerpt)))
        throw new Error('Select a retained source and its exact supporting excerpt.')
      attachFactorEvidence(factor, { ...reference, document_version: document.version }, document.filename, actor)
    })}>Link evidence to current factor value</button>
  </details></div>
}
