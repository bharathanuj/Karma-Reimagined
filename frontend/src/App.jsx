import React, { useEffect, useState } from 'react'
import Nav from './components/Nav.jsx'
import FormulaStrip from './components/FormulaStrip.jsx'
import Sidebar from './components/Sidebar.jsx'
import { ProjectProvider, useProject } from './ProjectContext.jsx'
import { ThemeProvider } from './ThemeContext.jsx'
import { WorkspaceProvider } from './WorkspaceContext.jsx'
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

  const renderPage = () => {
    switch (page) {
      case 'setup':         return <><BaselineSetup key={activeProject?.id} /><Setup onComplete={() => setPage('dashboard')} /><RiskEvidence /><RiskHistory /></>
      case 'dashboard':     return <><OperationalOverview onNavigate={setPage} /><Dashboard onNavigate={setPage} onOpenWorkspace={() => setSidebarOpen(true)} /></>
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
      <Nav activePage={page} onNavigate={setPage} onToggleSidebar={() => setSidebarOpen(o => !o)} />
      <FormulaStrip />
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
