import React, { useState } from 'react'
import Nav from './components/Nav.jsx'
import FormulaStrip from './components/FormulaStrip.jsx'
import Sidebar from './components/Sidebar.jsx'
import { ProjectProvider, useProject } from './ProjectContext.jsx'
import { ThemeProvider } from './ThemeContext.jsx'
import Setup from './pages/Setup.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Timeline from './pages/Timeline.jsx'
import WhatIf from './pages/WhatIf.jsx'
import Upload from './pages/Upload.jsx'
import { Decision, Intelligence, Architecture } from './pages/StaticPages.jsx'

function AppContent() {
  const [page, setPage] = useState('setup')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const {
    activeCompany, setActiveCompany,
    activeProject, setActiveProject, loadProjectFromDB,
    projectName, computed, resetProject,
  } = useProject()

  const renderPage = () => {
    switch (page) {
      case 'setup':         return <Setup onComplete={() => setPage('dashboard')} />
      case 'dashboard':     return <Dashboard onNavigate={setPage} />
      case 'decision':      return <Decision />
      case 'timeline':      return <Timeline />
      case 'intelligence':  return <Intelligence />
      case 'whatif':        return <WhatIf />
      case 'upload':        return <Upload onNavigate={setPage} />
      case 'architecture':  return <Architecture />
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
        <AppContent />
      </ProjectProvider>
    </ThemeProvider>
  )
}
