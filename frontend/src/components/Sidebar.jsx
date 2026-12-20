import React, { useEffect, useState } from 'react'
import { api } from '../api.js'
import { Button, SectionTitle, Spinner, TextInput } from './ui.jsx'

/**
 * Right-side collapsible drawer.
 *
 * Content:
 * - Company selector / creator (top)
 * - Saved projects list for the active company (with load / delete)
 * - Recent documents log for the currently-loaded project
 * - Current project state summary (PRI, last updated)
 *
 * Deliberately doesn't touch the main app layout — overlays on top with a
 * backdrop, so main pages don't have to reflow when it opens.
 */
export default function Sidebar({
  open,
  onClose,
  activeCompany,
  onCompanyChange,
  activeProject,
  onLoadProject,
  onNewProject,
  currentPRI,
  currentProjectName,
}) {
  const [companies, setCompanies] = useState([])
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(false)
  const [newCompanyName, setNewCompanyName] = useState('')
  const [newProjectName, setNewProjectName] = useState('')
  const [showNewCompany, setShowNewCompany] = useState(false)
  const [showNewProject, setShowNewProject] = useState(false)

  const refreshCompanies = async () => {
    try {
      const list = await api.listCompanies()
      setCompanies(list)
    } catch (err) {
      console.error('sidebar: refresh companies failed', err)
    }
  }

  const refreshProjects = async (companyId) => {
    if (!companyId) { setProjects([]); return }
    setLoading(true)
    try {
      const list = await api.listProjects(companyId)
      setProjects(list)
    } catch (err) {
      console.error('sidebar: refresh projects failed', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { if (open) refreshCompanies() }, [open])
  useEffect(() => { if (activeCompany) refreshProjects(activeCompany.id) }, [activeCompany])

  const handleCreateCompany = async () => {
    const name = newCompanyName.trim()
    if (!name) return
    const created = await api.createCompany({ name })
    setNewCompanyName('')
    setShowNewCompany(false)
    await refreshCompanies()
    onCompanyChange(created)
  }

  const handleCreateProject = async () => {
    if (!activeCompany) return
    const name = newProjectName.trim() || 'Untitled Project'
    const created = await api.createProject({ company_id: activeCompany.id, name })
    setNewProjectName('')
    setShowNewProject(false)
    await refreshProjects(activeCompany.id)
    onNewProject(created)
  }

  const handleDelete = async (projectId) => {
    if (!confirm('Delete this project? This cannot be undone.')) return
    await api.deleteProject(projectId)
    await refreshProjects(activeCompany.id)
  }

  return (
    <>
      {open && (
        <div
          onClick={onClose}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)',
            zIndex: 300, backdropFilter: 'blur(2px)',
          }}
        />
      )}
      <aside
        className={open ? 'animate-slide-in-right' : ''}
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: 340, maxWidth: '90vw',
          background: 'var(--surface)',
          borderLeft: '1px solid var(--border)',
          zIndex: 301,
          transform: open ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.25s ease',
          display: 'flex', flexDirection: 'column',
          overflowY: 'auto',
        }}
      >
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 20px', borderBottom: '1px solid var(--border)',
          position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 1,
        }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>Workspace</div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              Companies · Projects
            </div>
          </div>
          <button onClick={onClose} style={{
            background: 'transparent', border: '1px solid var(--border)',
            color: 'var(--text-muted)', width: 28, height: 28,
            borderRadius: 'var(--radius-sm)', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>✕</button>
        </div>

        <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Current project summary */}
          {currentProjectName && (
            <div style={{
              background: 'var(--accent-soft)',
              border: '1px solid var(--accent-border)',
              borderRadius: 'var(--radius)',
              padding: '12px 14px',
            }}>
              <div style={{ fontSize: 10, color: 'var(--accent)', textTransform: 'uppercase', letterSpacing: '0.8px', fontWeight: 600, marginBottom: 4 }}>
                Active session
              </div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>
                {currentProjectName}
              </div>
              {currentPRI !== null && currentPRI !== undefined && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Current PRI: <strong style={{ color: 'var(--accent)' }}>{currentPRI}</strong>
                </div>
              )}
            </div>
          )}

          {/* Company selector */}
          <div>
            <SectionTitle style={{ marginBottom: 10 }}>Company</SectionTitle>
            <select
              value={activeCompany?.id || ''}
              onChange={e => {
                const c = companies.find(x => x.id === Number(e.target.value))
                onCompanyChange(c || null)
              }}
              style={{
                width: '100%', background: 'var(--surface-2)', border: '1px solid var(--border)',
                color: 'var(--text)', fontSize: 13, padding: '8px 10px',
                borderRadius: 'var(--radius)', outline: 'none',
              }}
            >
              <option value="">— select company —</option>
              {companies.map(c => (
                <option key={c.id} value={c.id}>{c.name} ({c.project_count})</option>
              ))}
            </select>

            {!showNewCompany ? (
              <button onClick={() => setShowNewCompany(true)} style={{
                marginTop: 8, background: 'transparent', border: 'none',
                color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', padding: 0,
              }}>+ New company</button>
            ) : (
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <TextInput value={newCompanyName} onChange={e => setNewCompanyName(e.target.value)} placeholder="Company name" style={{ fontSize: 12, padding: '6px 10px' }} />
                <Button variant="primary" onClick={handleCreateCompany} style={{ fontSize: 12, padding: '6px 12px' }}>Add</Button>
                <Button variant="subtle" onClick={() => { setShowNewCompany(false); setNewCompanyName('') }} style={{ fontSize: 12, padding: '6px 12px' }}>Cancel</Button>
              </div>
            )}
          </div>

          {/* Projects list */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <SectionTitle style={{ marginBottom: 0 }}>Projects</SectionTitle>
              {activeCompany && !showNewProject && (
                <button onClick={() => setShowNewProject(true)} style={{
                  background: 'transparent', border: 'none',
                  color: 'var(--text-muted)', fontSize: 12, cursor: 'pointer', padding: 0,
                }}>+ New</button>
              )}
            </div>

            {showNewProject && (
              <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
                <TextInput value={newProjectName} onChange={e => setNewProjectName(e.target.value)} placeholder="Project name" style={{ fontSize: 12, padding: '6px 10px' }} />
                <Button variant="primary" onClick={handleCreateProject} style={{ fontSize: 12, padding: '6px 12px' }}>Add</Button>
                <Button variant="subtle" onClick={() => { setShowNewProject(false); setNewProjectName('') }} style={{ fontSize: 12, padding: '6px 12px' }}>Cancel</Button>
              </div>
            )}

            {!activeCompany && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' }}>Select a company to see projects.</div>
            )}

            {activeCompany && loading && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 12 }}>
                <Spinner /> Loading…
              </div>
            )}

            {activeCompany && !loading && projects.length === 0 && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' }}>No saved projects yet.</div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {projects.map(p => (
                <div key={p.id} style={{
                  background: activeProject?.id === p.id ? 'var(--accent-soft)' : 'var(--surface-2)',
                  border: `1px solid ${activeProject?.id === p.id ? 'var(--accent-border)' : 'var(--border)'}`,
                  borderRadius: 'var(--radius)',
                  padding: '10px 12px',
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {p.name}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                        {p.pri !== null ? `PRI ${p.pri} · ${p.risk_label || ''}` : 'Not analysed yet'}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 2 }}>
                        Updated {new Date(p.updated_at).toLocaleString()}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        onClick={() => onLoadProject(p)}
                        style={{
                          background: 'transparent', border: '1px solid var(--border)',
                          color: 'var(--text-secondary)', fontSize: 11, padding: '3px 8px',
                          borderRadius: 'var(--radius-sm)', cursor: 'pointer',
                        }}
                      >Load</button>
                      <button
                        onClick={() => handleDelete(p.id)}
                        style={{
                          background: 'transparent', border: '1px solid var(--border)',
                          color: 'var(--text-muted)', fontSize: 11, padding: '3px 6px',
                          borderRadius: 'var(--radius-sm)', cursor: 'pointer',
                        }}
                      >✕</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Document history for currently-loaded project */}
          {activeProject?.documents?.length > 0 && (
            <div>
              <SectionTitle style={{ marginBottom: 10 }}>Recent Documents</SectionTitle>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {activeProject.documents.slice(-6).reverse().map(d => (
                  <div key={d.id} style={{
                    background: 'var(--surface-2)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius)', padding: '8px 10px',
                  }}>
                    <div style={{ fontSize: 12, color: 'var(--text)', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {d.filename}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                      {d.size_kb} KB · {new Date(d.uploaded_at).toLocaleDateString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  )
}
