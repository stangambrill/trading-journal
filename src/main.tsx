import { StrictMode, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter, Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './index.css'
import { db, download, exportBackup } from './lib/db'
import { WORKSPACES } from './lib/calc'
import { Segmented, WorkspaceProvider, useWorkspace } from './ui'
import Dashboard from './pages/Dashboard'
import Trades, { TradeDetail } from './pages/Trades'
import TradeForm from './pages/TradeForm'
import CalendarPage from './pages/Calendar'
import Accounts from './pages/Accounts'
import Settings from './pages/Settings'

const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
)
const NAV: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/', label: 'Dashboard', icon: icon('M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z') },
  { to: '/trades', label: 'Trades', icon: icon('M4 6h16M4 12h16M4 18h10') },
  { to: '/calendar', label: 'Calendar', icon: icon('M4 5h16v15H4zM4 10h16M9 3v4M15 3v4') },
  { to: '/accounts', label: 'Accounts', icon: icon('M3 7h18v12H3zM3 11h18M7 15h3') },
  { to: '/settings', label: 'Settings', icon: icon('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12h2M3 12h2M12 3v2M12 19v2M17 7l1.4-1.4M5.6 18.4 7 17M17 17l1.4 1.4M5.6 5.6 7 7') },
]
const plus = icon('M12 5v14M5 12h14')

const WEEK = 7 * 24 * 3600 * 1000

function BackupReminder() {
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState('')
  const due = useLiveQuery(async () => {
    if ((await db.trades.count()) === 0) return false
    const last = (await db.settings.get('lastBackup'))?.value as number | undefined
    return !last ? 'never' : Date.now() - last > WEEK ? 'stale' : false
  })
  if (!due || hidden) return null
  return (
    <div role="status" className="card mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
      <span className="text-dim">
        Your data only lives in this browser. {due === 'never' ? "You haven't backed it up yet." : "It's been over a week since your last backup."}
        {error && <span className="mt-1 block text-loss">Backup failed: {error}</span>}
      </span>
      <div className="flex gap-2">
        <button className="btn" onClick={() => setHidden(true)}>Later</button>
        <button className="btn-primary" onClick={async () => {
          try {
            download(await exportBackup(), `trading-journal-${new Date().toISOString().slice(0, 10)}.json`)
            setError('')
          } catch (e) {
            setError((e as Error).message)
          }
        }}>
          Back up now
        </button>
      </div>
    </div>
  )
}

function Shell() {
  const { ws, setWs } = useWorkspace()
  const { pathname } = useLocation()
  const navCls = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-card-2 text-ink' : 'text-dim hover:text-ink'}`
  return (
    <div className="min-h-dvh md:flex">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line px-4 py-6 md:flex">
        <Link to="/" className="mb-8 flex items-center gap-2.5 px-3 text-[15px] font-semibold tracking-tight">
          <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true"><rect width="32" height="32" rx="7" fill="#141414" /><path d="M6 22l6-7 5 4 9-11" stroke="#34D399" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Trading Journal
        </Link>
        <Link to="/trade/new" className="btn-primary mb-6">{plus} Log trade</Link>
        <nav aria-label="Main" className="flex flex-col gap-1">
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.to === '/'} className={navCls}>{n.icon}{n.label}</NavLink>)}
        </nav>
      </aside>

      <div className="min-w-0 flex-1 pb-24 md:pb-0">
        <header className="sticky top-0 z-10 flex items-center justify-center border-b border-line bg-bg/85 px-4 py-3 backdrop-blur">
          <Segmented label="Workspace" value={ws} options={WORKSPACES} onChange={setWs} />
        </header>
        <main className="mx-auto max-w-7xl px-4 py-6 md:px-8">
          <BackupReminder />
          <div key={pathname} className="page">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/trades" element={<Trades />} />
              <Route path="/trade/new" element={<TradeForm />} />
              <Route path="/trade/:id" element={<TradeDetail />} />
              <Route path="/trade/:id/edit" element={<TradeForm />} />
              <Route path="/calendar" element={<CalendarPage />} />
              <Route path="/accounts" element={<Accounts />} />
              <Route path="/settings" element={<Settings />} />
            </Routes>
          </div>
        </main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-6 border-t border-line bg-bg/95 backdrop-blur md:hidden">
        {[NAV[0], NAV[1], { to: '/trade/new', label: 'Log', icon: plus }, ...NAV.slice(2)].map((n) => (
          <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => `flex flex-col items-center gap-1 py-2.5 text-[11px] ${isActive ? 'text-ink' : 'text-faint'}`}>
            {n.icon}{n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <WorkspaceProvider>
        <Shell />
      </WorkspaceProvider>
    </HashRouter>
  </StrictMode>,
)
