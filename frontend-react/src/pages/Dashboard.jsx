import React, { useState, useEffect, useRef } from 'react'
import { useSocket } from '../SocketContext'
import styles from './Dashboard.module.css'

const ICONS  = { Human: '🧍', Animal: '🐾', Vehicle: '🚗' }
const TITLES = { Human: 'Human Detected', Animal: 'Animal Detected', Vehicle: 'Vehicle Detected' }
const COLOR  = { Human: 'human', Animal: 'animal', Vehicle: 'vehicle' }

/* ── Toast ── */
function Toasts({ toasts }) {
  return (
    <div className={styles.toastZone}>
      {toasts.map(t => (
        <div key={t.id} className={`${styles.toast} ${styles[COLOR[t.type]]}`}>
          <span className={styles.toastIco}>{ICONS[t.type]}</span>
          <div>
            <div className={styles.toastTitle}>{TITLES[t.type]}</div>
            <div className={styles.toastSub}>{t.camera} · {t.confidence}% conf</div>
          </div>
        </div>
      ))}
    </div>
  )
}

/* ── Stat card ── */
function StatCard({ label, value, type, icon }) {
  return (
    <div className={`${styles.stat} ${styles[type]}`}>
      <div className={styles.statTop}>
        <span className={styles.statIcon}>{icon}</span>
        <span className={`${styles.statBadge} ${styles[type]}`}>{type}</span>
      </div>
      <div className={styles.statVal}>{value}</div>
      <div className={styles.statLabel}>{label}</div>
    </div>
  )
}

/* ── Alert card ── */
function AlertCard({ event }) {
  const t = new Date(event.timestamp)
  const ts = `${String(t.getHours()).padStart(2,'0')}:${String(t.getMinutes()).padStart(2,'0')}:${String(t.getSeconds()).padStart(2,'0')}`
  const col = COLOR[event.type]
  return (
    <div className={`${styles.alert} ${styles[col]}`}>
      <div className={`${styles.alertStripe} ${styles[col]}`}/>
      <div className={`${styles.alertIco} ${styles[col]}`}>{ICONS[event.type]}</div>
      <div className={styles.alertBody}>
        <div className={`${styles.alertTitle} ${styles[col]}`}>{TITLES[event.type]}</div>
        <div className={styles.alertDesc}>{event.camera} · YOLOv8 Detection Engine</div>
        <div className={styles.chips}>
          <span className={`${styles.chip} ${styles.chipConf} ${styles[col]}`}>↑ {event.confidence}%</span>
          <span className={styles.chip}>{event.camera}</span>
          <span className={styles.chip}>{event.type}</span>
        </div>
      </div>
      <div className={styles.alertTime}>{ts}</div>
    </div>
  )
}

/* ── Timeline row ── */
function TlRow({ event }) {
  const t = new Date(event.timestamp)
  const ts = `${String(t.getHours()).padStart(2,'0')}:${String(t.getMinutes()).padStart(2,'0')}:${String(t.getSeconds()).padStart(2,'0')}`
  return (
    <div className={styles.tlRow}>
      <span className={`${styles.tlDot} ${styles[COLOR[event.type]]}`}/>
      <div>
        <div className={styles.tlType}>{event.type}</div>
        <div className={styles.tlMeta}>{event.camera} · {ts}</div>
      </div>
    </div>
  )
}

/* ── Syslog ── */
function SysLog({ entries }) {
  const ref = useRef(null)
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [entries])
  return (
    <div className={styles.syslog} ref={ref}>
      {entries.map((e, i) => (
        <div key={i} className={styles.logRow}>
          <span className={styles.logTime}>{e.time}</span>
          <span className={`${styles.logMsg} ${e.type ? styles[e.type] : ''}`}>{e.msg}</span>
        </div>
      ))}
    </div>
  )
}

/* ── Dashboard ── */
export default function Dashboard() {
  const { connected, events, counts, clearEvents } = useSocket()
  const [toasts, setToasts]     = useState([])
  const [logs, setLogs]         = useState([])
  const prevCount = useRef(0)

  const addLog = (msg, type = '') => {
    const now = new Date()
    const time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}:${String(now.getSeconds()).padStart(2,'0')}`
    setLogs(prev => [...prev.slice(-49), { time, msg, type }])
  }

  // Log connection changes
  useEffect(() => {
    addLog(connected ? 'Server connected — live YOLO feed active' : 'Server offline — waiting…', connected ? 'ok' : 'err')
  }, [connected])

  // Toast + log on new events
  useEffect(() => {
    if (events.length === 0) return
    const latest = events[0]
    if (events.length === prevCount.current) return
    prevCount.current = events.length

    const id = `${Date.now()}`
    setToasts(prev => [...prev, { ...latest, id }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3200)
    addLog(`${latest.type} — ${latest.confidence}% — ${latest.camera}`, latest.type === 'Human' ? 'err' : 'ok')
  }, [events])

  const total = counts.Human + counts.Animal + counts.Vehicle

  return (
    <div className={styles.page}>
      <Toasts toasts={toasts} />

      {/* ── Left sidebar ── */}
      <aside className={styles.sidebar}>
        <div className={styles.sideSection}>
          <div className={styles.sectionLabel}>Detection Stats</div>
          <div className={styles.statsGrid}>
            <div className={`${styles.statTotal}`}>
              <div className={styles.statTotalNum}>{total}</div>
              <div className={styles.statTotalLabel}>Total Detections</div>
            </div>
            <div className={styles.statRow}>
              <StatCard label="Humans"  value={counts.Human}   type="human"   icon="🧍" />
              <StatCard label="Animals" value={counts.Animal}  type="animal"  icon="🐾" />
              <StatCard label="Vehicles"value={counts.Vehicle} type="vehicle" icon="🚗" />
            </div>
          </div>
        </div>

        <div className={styles.sideSection} style={{flex:1, minHeight:0}}>
          <div className={styles.sectionLabel}>Recent Events</div>
          <div className={styles.tlList}>
            {events.length === 0
              ? <div className={styles.tlEmpty}>No events yet</div>
              : events.slice(0, 10).map((e, i) => <TlRow key={i} event={e} />)
            }
          </div>
        </div>

        <div className={styles.sideSection} style={{minHeight: 0}}>
          <div className={styles.sectionLabel}>System Log</div>
          <SysLog entries={logs} />
        </div>
      </aside>

      {/* ── Feed ── */}
      <div className={styles.feed}>
        <div className={styles.feedHeader}>
          <div>
            <div className={styles.feedTitle}>Detection Feed</div>
            <div className={styles.feedSub}>
              {connected
                ? <><span className={styles.livePip}/>Live · YOLOv8 model active</>
                : <><span className={styles.offlinePip}/>Server offline</>
              }
            </div>
          </div>
          <button className={styles.btnClear} onClick={clearEvents}>Clear feed</button>
        </div>

        <div className={styles.feedList}>
          {events.length === 0 ? (
            <div className={styles.empty}>
              <div className={styles.emptyIcon}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <circle cx="12" cy="12" r="3"/><path d="M20.2 10.9A9 9 0 1 1 3.8 10.9"/>
                  <line x1="2" y1="2" x2="22" y2="22" strokeWidth="1.5"/>
                </svg>
              </div>
              <div className={styles.emptyTitle}>No detections yet</div>
              <div className={styles.emptySub}>
                {connected ? 'YOLO is running — detections will appear here' : 'Start server.py to begin detection'}
              </div>
            </div>
          ) : (
            events.map((e, i) => <AlertCard key={`${e.id}-${i}`} event={e} />)
          )}
        </div>
      </div>
    </div>
  )
}