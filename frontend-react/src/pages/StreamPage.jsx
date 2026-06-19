import React, { useState, useRef, useEffect } from 'react'
import { useSocket } from '../SocketContext'
import styles from './StreamPage.module.css'

const PRESETS = [
  { label: ':8080/video',      port: 8080,  path: '/video' },
  { label: ':5000/video_feed', port: 5000,  path: '/video_feed' },
  { label: ':8080/shot.jpg',   port: 8080,  path: '/shot.jpg' },
  { label: ':4747/video',      port: 4747,  path: '/video' },
  { label: ':8554 (RTSP)',     port: 8554,  path: '' },
  { label: ':1935 (RTMP)',     port: 1935,  path: '' },
]

const ICONS = { Human: '🧍', Animal: '🐾', Vehicle: '🚗' }
const COLOR  = { Human: 'human', Animal: 'animal', Vehicle: 'vehicle' }

function pad(n) { return String(n).padStart(2, '0') }

export default function StreamPage() {
  const { connected, events } = useSocket()
  const [urlInput,   setUrlInput]   = useState('')
  const [streamURL,  setStreamURL]  = useState('')
  const [streaming,  setStreaming]  = useState(false)
  const [streamState, setStreamState] = useState('idle') // idle | connecting | live | error
  const [errorMsg,   setErrorMsg]   = useState('')
  const [fullscreen, setFullscreen] = useState(false)
  const imgRef      = useRef(null)
  const wrapRef     = useRef(null)
  const retryRef    = useRef(null)

  // Live overlay detections (last 5)
  const recentEvents = events.slice(0, 5)

  function buildURL(raw) {
    const s = raw.trim()
    if (!s) return null
    if (s.startsWith('http://') || s.startsWith('https://')) return s
    return 'http://' + s
  }

  function applyPreset(port, path) {
    const base = urlInput.trim()
      .replace(/^https?:\/\//, '')
      .split(':')[0]
      .split('/')[0]
    if (!base) return
    setUrlInput(`http://${base}:${port}${path}`)
  }

  function extractIP(raw) {
    return raw.trim()
      .replace(/^https?:\/\//, '')
      .split(':')[0]
      .split('/')[0]
  }

  const [scanResults, setScanResults] = useState([])
  const [scanning,    setScanning]    = useState(false)

  async function scanPorts() {
    const raw = urlInput.trim().replace(/^https?:\/\//, '').split(':')[0].split('/')[0]
    if (!raw) { alert('Enter an IP address first'); return }

    setScanning(true)
    setScanResults([])
    console.log('%c[Scan] Scanning ports on', 'color:#ffb627;font-weight:bold', raw)

    try {
      const res  = await fetch(`http://localhost:5000/api/scan?ip=${raw}`)
      const data = await res.json()
      console.log('[Scan] Results:', data)
      setScanResults(data.results || [])

      // Auto-fill first working URL
      const working = (data.results || []).find(r => r.reachable && r.status === 200)
      if (working) {
        setUrlInput(working.url)
        console.log('%c[Scan] FOUND working URL:', 'color:#00e589', working.url)
      }
    } catch(e) {
      console.error('[Scan] Failed — is server.py running?', e)
    }
    setScanning(false)
  }

  async function testConnection() {
    const url = buildURL(urlInput)
    if (!url) return
    console.log('%c[Test] -- TESTING CONNECTION --', 'color:#ffb627;font-weight:bold')
    console.log('[Test] URL:', url)

    // 1. Check server.py is up
    try {
      const status = await fetch('http://localhost:5000/api/status', { signal: AbortSignal.timeout(3000) })
      const data = await status.json()
      console.log('[Test] OK server.py reachable:', data)
    } catch(e) {
      console.error('[Test] FAIL server.py NOT reachable — is it running?', e.message)
      setErrorMsg('server.py is not reachable at localhost:5000 — start it first!')
      setStreamState('error')
      return
    }

    // 2. Ask server.py to test the camera URL
    const testURL = `http://localhost:5000/proxy_stream?url=${encodeURIComponent(url)}`
    console.log('[Test] Asking server.py to fetch:', url)
    console.log('[Test] Via proxy:', testURL)
    console.log('[Test] Check your server.py terminal for [proxy] logs now')

    // 3. Quick fetch to trigger server log
    try {
      const ctrl = new AbortController()
      setTimeout(() => ctrl.abort(), 4000)
      await fetch(testURL, { signal: ctrl.signal })
      console.log('[Test] OK Proxy responded — stream should work')
    } catch(e) {
      if (e.name === 'AbortError') {
        console.log('[Test] Request aborted after 4s (normal for streaming)')
      } else {
        console.error('[Test] FAIL Proxy fetch failed:', e.message)
      }
    }
  }

  function startStream() {
    const url = buildURL(urlInput)
    if (!url) return

    const proxied = `http://localhost:5000/proxy_stream?url=${encodeURIComponent(url)}`

    console.log('%c[Stream] -- CONNECT --', 'color:#3b9eff;font-weight:bold')
    console.log('[Stream] Original URL :', url)
    console.log('[Stream] Proxy URL    :', proxied)
    console.log('[Stream] server.py connected:', connected)

    setStreamURL(url)
    setStreaming(true)
    setStreamState('connecting')
    setErrorMsg('')

    if (imgRef.current) {
      const src = proxied + '&_t=' + Date.now()
      console.log('[Stream] Setting img.src:', src)
      imgRef.current.src = src
    }
  }

  function stopStream() {
    setStreaming(false)
    setStreamState('idle')
    setStreamURL('')
    setErrorMsg('')
    clearTimeout(retryRef.current)
    if (imgRef.current) imgRef.current.src = ''
  }

  function onImgLoad() {
    console.log('%c[Stream] OK Stream loaded successfully!', 'color:#00e589;font-weight:bold')
    console.log('[Stream] img.naturalWidth :', imgRef.current?.naturalWidth)
    console.log('[Stream] img.naturalHeight:', imgRef.current?.naturalHeight)
    setStreamState('live')
  }

  function onImgError() {
    if (!streaming) return
    console.log('%c[Stream] ERROR img.onerror fired', 'color:#ff3347;font-weight:bold')
    console.log('[Stream] streamURL   :', streamURL)
    console.log('[Stream] img.src     :', imgRef.current?.src)
    console.log('[Stream] connected   :', connected)
    console.log('[Stream] protocol    :', window.location.protocol)
    console.log('[Stream] Tip: Check server.py terminal for [proxy] logs')

    setStreamState('error')
    if (!connected) {
      setErrorMsg('server.py is not running — start it first: python server.py')
    } else {
      setErrorMsg(`Cannot reach ${streamURL} — see server.py terminal for details`)
    }
  }

  function toggleFullscreen() {
    if (!fullscreen) {
      wrapRef.current?.requestFullscreen?.()
    } else {
      document.exitFullscreen?.()
    }
    setFullscreen(f => !f)
  }

  // Snapshot refresh for non-MJPEG (shot.jpg style)
  useEffect(() => {
    if (!streaming || streamState !== 'live') return
    const isSnapshot = /\.(jpg|jpeg|png)(\?|$)/i.test(streamURL)
    if (!isSnapshot) return
    const t = setInterval(() => {
      if (imgRef.current) {
        const proxied = `http://localhost:5000/proxy_stream?url=${encodeURIComponent(streamURL)}`
        imgRef.current.src = proxied + '&_t=' + Date.now()
      }
    }, 500)   // refresh every 500ms for smooth snapshot stream
    return () => clearInterval(t)
  }, [streaming, streamState, streamURL])

  useEffect(() => () => clearTimeout(retryRef.current), [])

  const ip = extractIP(urlInput)
  const proxyURL = streamURL ? `http://localhost:5000/proxy_stream?url=${encodeURIComponent(streamURL)}` : ''

  return (
    <div className={styles.page}>

      {/* ── Left: controls + detections ── */}
      <aside className={styles.sidebar}>
        <div className={styles.section}>
          <div className={styles.sectionLabel}>Stream Source</div>

          <input
            className={styles.urlInput}
            value={urlInput}
            onChange={e => setUrlInput(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && startStream()}
            placeholder="192.168.x.x  or  full URL"
          />

          <div className={styles.presetLabel}>Quick port presets</div>
          <div className={styles.presets}>
            {PRESETS.map(p => (
              <button
                key={p.label}
                className={styles.presetBtn}
                onClick={() => applyPreset(p.port, p.path)}
                disabled={!ip}
                title={!ip ? 'Enter an IP first' : ''}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className={styles.btnRow}>
            <button className={styles.btnScan} onClick={scanPorts} disabled={scanning || !urlInput.trim()}>
              {scanning ? '⟳ Scanning…' : '⚡ Scan Ports'}
            </button>
            <button className={styles.btnTest} onClick={testConnection} disabled={!urlInput.trim()}>
              Test
            </button>
          </div>

          {/* Scan results */}
          {scanResults.length > 0 && (
            <div className={styles.scanResults}>
              <div className={styles.scanTitle}>Port Scan Results</div>
              {scanResults.filter(r => r.reachable).map((r, i) => (
                <button
                  key={i}
                  className={`${styles.scanRow} ${r.status === 200 ? styles.scanGood : styles.scanWarn}`}
                  onClick={() => setUrlInput(r.url)}
                >
                  <span className={styles.scanDot}>{r.status === 200 ? '●' : '○'}</span>
                  <span className={styles.scanUrl}>{r.url}</span>
                  <span className={styles.scanStatus}>{r.status}</span>
                </button>
              ))}
              {scanResults.filter(r => r.reachable).length === 0 && (
                <div className={styles.scanNone}>
                  No open ports found — check phone &amp; PC are on same WiFi
                </div>
              )}
            </div>
          )}

          <div className={styles.btnRow}>
            {!streaming ? (
              <button className={styles.btnConnect} onClick={startStream} disabled={!urlInput.trim()}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polygon points="5 3 19 12 5 21 5 3"/></svg>
                Connect
              </button>
            ) : (
              <button className={styles.btnStop} onClick={stopStream}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="3" width="18" height="18"/></svg>
                Stop
              </button>
            )}
          </div>

          {streamState === 'error' && (
            <div className={styles.errorBox}>
              <div className={styles.errorTitle}>⚠ Stream Error</div>
              <div className={styles.errorMsg}>{errorMsg}</div>
              {connected && (
                <div className={styles.proxyNote}>
                  Auto-trying proxy…<br/>
                  <span className={styles.proxyUrl}>{proxyURL}</span>
                </div>
              )}
            </div>
          )}

          {streaming && streamURL && (
            <div className={styles.infoBox}>
              <div className={styles.infoRow}><span>URL</span><span className={styles.infoVal}>{streamURL.length > 36 ? streamURL.slice(0,36)+'…' : streamURL}</span></div>
              <div className={styles.infoRow}><span>State</span>
                <span className={`${styles.infoVal} ${streamState === 'live' ? styles.liveText : streamState === 'error' ? styles.errText : styles.dimText}`}>
                  {streamState.toUpperCase()}
                </span>
              </div>
              {connected && (
                <div className={styles.infoRow}><span>Proxy</span><span className={`${styles.infoVal} ${styles.dimText}`}>localhost:5000</span></div>
              )}
            </div>
          )}
        </div>

        {/* Recent detections overlay */}
        <div className={styles.section} style={{flex:1, minHeight:0}}>
          <div className={styles.sectionLabel}>Latest Detections</div>
          <div className={styles.detList}>
            {recentEvents.length === 0
              ? <div className={styles.detEmpty}>No detections yet</div>
              : recentEvents.map((e, i) => {
                  const t = new Date(e.timestamp)
                  const ts = `${pad(t.getHours())}:${pad(t.getMinutes())}:${pad(t.getSeconds())}`
                  return (
                    <div key={i} className={`${styles.detRow} ${styles[COLOR[e.type]]}`}>
                      <span className={styles.detIco}>{ICONS[e.type]}</span>
                      <div className={styles.detBody}>
                        <div className={styles.detType}>{e.type}</div>
                        <div className={styles.detMeta}>{e.confidence}% · {ts}</div>
                      </div>
                      <span className={`${styles.detDot} ${styles[COLOR[e.type]]}`}/>
                    </div>
                  )
                })
            }
          </div>
        </div>
      </aside>

      {/* ── Main: video player ── */}
      <div className={styles.playerWrap} ref={wrapRef}>
        {/* Top bar */}
        <div className={styles.playerBar}>
          <div className={styles.playerBarLeft}>
            <span className={`${styles.recDot} ${streamState === 'live' ? styles.recLive : ''}`}/>
            <span className={styles.camLabel}>CAM-01</span>
            {streamState === 'live' && <span className={styles.liveTag}>● LIVE</span>}
            {streamState === 'connecting' && <span className={styles.connectingTag}>CONNECTING…</span>}
          </div>
          {streaming && (
            <button className={styles.btnFullscreen} onClick={toggleFullscreen} title="Fullscreen">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
              </svg>
            </button>
          )}
        </div>

        {/* Video area */}
        <div className={styles.videoArea}>
          {/* Idle state */}
          {streamState === 'idle' && (
            <div className={styles.idleState}>
              <div className={styles.idleRing}>
                <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                  <circle cx="12" cy="12" r="3"/><path d="M20.2 10.9A9 9 0 1 1 3.8 10.9"/>
                </svg>
              </div>
              <div className={styles.idleTitle}>No stream connected</div>
              <div className={styles.idleSub}>Enter your camera IP on the left and click Connect</div>
            </div>
          )}

          {/* Connecting spinner */}
          {streamState === 'connecting' && (
            <div className={styles.connectingState}>
              <div className={styles.spinner}/>
              <div className={styles.connectingText}>Connecting to stream…</div>
            </div>
          )}

          {/* Error state */}
          {streamState === 'error' && (
            <div className={styles.errorState}>
              <div className={styles.errorIco}>📡</div>
              <div className={styles.errorStateTitle}>Stream Unavailable</div>
              <div className={styles.errorStateSub}>{errorMsg || 'Check URL and try again'}</div>
            </div>
          )}

          {/* The actual stream image */}
          {streaming && (
            <img
              ref={imgRef}
              className={`${styles.streamImg} ${streamState === 'live' ? styles.streamVisible : ''}`}
              alt="live stream"
              onLoad={onImgLoad}
              onError={onImgError}
            />
          )}

          {/* Live detection overlay badges */}
          {streamState === 'live' && recentEvents.length > 0 && (
            <div className={styles.overlayBadges}>
              {recentEvents.slice(0,3).map((e, i) => (
                <div key={i} className={`${styles.overlayBadge} ${styles[COLOR[e.type]]}`}>
                  {ICONS[e.type]} {e.type} {e.confidence}%
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom info bar */}
        <div className={styles.playerFooter}>
          <span className={styles.footerMono}>
            {streamURL || 'No stream source'}
          </span>
          <span className={`${styles.footerMono} ${connected ? styles.liveText : styles.errText}`}>
            {connected ? '● ML Active' : '○ ML Offline'}
          </span>
        </div>
      </div>
    </div>
  )
}