import React from 'react'
import { BrowserRouter, Routes, Route, NavLink } from 'react-router-dom'
import { SocketProvider } from './SocketContext'
import Dashboard from './pages/Dashboard'
import StreamPage from './pages/StreamPage'
import { useSocket } from './SocketContext'
import styles from './App.module.css'

function Nav() {
  const { connected } = useSocket()
  return (
    <nav className={styles.nav}>
      <div className={styles.logo}>
        <span className={styles.logoIcon}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M12 2l8 4v6c0 5-3.5 9-8 10C8.5 21 5 17 4 12V6l8-4z"/>
          </svg>
        </span>
        <span>SmartSurv</span>
      </div>

      <div className={styles.navLinks}>
        <NavLink to="/"       className={({isActive}) => isActive ? `${styles.navLink} ${styles.active}` : styles.navLink}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
          Dashboard
        </NavLink>
        <NavLink to="/stream" className={({isActive}) => isActive ? `${styles.navLink} ${styles.active}` : styles.navLink}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M20.2 10.9A9 9 0 1 1 3.8 10.9"/></svg>
          Live Stream
        </NavLink>
      </div>

      <div className={`${styles.connBadge} ${connected ? styles.live : styles.offline}`}>
        <span className={`${styles.connDot} ${connected ? styles.liveDot : ''}`}/>
        {connected ? 'Connected' : 'Offline'}
      </div>
    </nav>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <SocketProvider>
        <div className={styles.shell}>
          <Nav />
          <main className={styles.main}>
            <Routes>
              <Route path="/"       element={<Dashboard />} />
              <Route path="/stream" element={<StreamPage />} />
            </Routes>
          </main>
        </div>
      </SocketProvider>
    </BrowserRouter>
  )
}