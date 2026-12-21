import React, { useEffect, useState } from 'react'
import Nav from './components/Nav.jsx'
import FormulaStrip from './components/FormulaStrip.jsx'
import Sidebar from './components/Sidebar.jsx'
import { ProjectProvider, useProject } from './ProjectContext.jsx'
import { ThemeProvider } from './ThemeContext.jsx'
import { WorkspaceProvider, useWorkspace } from './WorkspaceContext.jsx'
import { BaselineSetup, Contracts, OperationalDecision, OperationalOverview, RiskEvidence, RiskHistory, ScheduleScenarios, SiteUpdates, Tracker, Vendors, WorkspaceArchitecture } from './pages/Workspace.jsx'
import Setup from './pages/Setup.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Timeline from './pages/Timeline.jsx'
import WhatIf from './pages/WhatIf.jsx'
import { Decision } from './pages/StaticPages.jsx'

function AppContent() {
  const [page, setPage] = useState('setup')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  useEffect(() => { window.scrollTo(0, 0) }, [page])
  const {
    activeCompany, setActiveCompany,
    activeProject, setActiveProject, loadProjectFromDB,
    projectName, computed, resetProject, calculationError,
  } = useProject()

  const { state } = useWorkspace()
  const ready = Boolean(activeProject && state?.schedules?.length)
  const visiblePage = ready ? page : 'setup'

  const renderPage = () => {
    switch (visiblePage) {
      case 'setup':         return activeProject ? <BaselineSetup key={activeProject.id} /> : <section className="workspace workspace-card"><h2>Set up your project</h2><p>Create a project or load an existing one to review its baseline.</p><button onClick={() => setSidebarOpen(true)}>Open workspace</button></section>
      case 'dashboard':     return <><OperationalOverview onNavigate={setPage} /><Dashboard onNavigate={setPage} onOpenWorkspace={() => setSidebarOpen(true)} /><Setup onComplete={() => window.scrollTo(0, 0)} /><RiskEvidence /><RiskHistory /></>
      case 'decision':      return <><OperationalDecision /><Decision /></>
      case 'timeline':      return <><OperationalOverview onNavigate={setPage} /><Timeline /></>
      case 'whatif':        return <><ScheduleScenarios /><WhatIf /></>
      case 'tracker':       return <Tracker onNavigate={setPage} />
      case 'vendors':       return <Vendors />
      case 'site':          return <SiteUpdates />
      case 'contracts':     return <Contracts onNavigate={setPage} />
      case 'architecture':  return <WorkspaceArchitecture />
      default:              return <Setup onComplete={() => setPage('dashboard')} />
    }
  }

  const handleLoadProject = (dbProject) => {
    loadProjectFromDB(dbProject)
    setSidebarOpen(false)
    setPage('dashboard')
  }

  const handleNewProject = (dbProject) => {
    resetProject()
    setActiveProject(dbProject)
    setSidebarOpen(false)
    setPage('setup')
  }

  return (
    <>
      <Nav ready={ready} activePage={visiblePage} onNavigate={setPage} onToggleSidebar={() => setSidebarOpen(o => !o)} />
      {ready && <FormulaStrip />}
      {calculationError && <p role="alert" style={{padding:16}}>Risk calculation failed. {calculationError}</p>}
      <main>{renderPage()}</main>
      <Sidebar
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        activeCompany={activeCompany}
        onCompanyChange={setActiveCompany}
        activeProject={activeProject}
        onLoadProject={handleLoadProject}
        onNewProject={handleNewProject}
        currentPRI={computed?.pri}
        currentProjectName={projectName || activeProject?.name}
      />
    </>
  )
}

export default function App() {
  return (
    <ThemeProvider>
      <ProjectProvider>
        <WorkspaceProvider><AppContent /></WorkspaceProvider>
      </ProjectProvider>
    </ThemeProvider>
  )
}
