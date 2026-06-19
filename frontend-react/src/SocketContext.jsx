import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react'
import { io } from 'socket.io-client'

const SocketContext = createContext(null)

export function SocketProvider({ children }) {
  const [connected, setConnected]   = useState(false)
  const [events, setEvents]         = useState([])
  const [counts, setCounts]         = useState({ Human: 0, Animal: 0, Vehicle: 0 })
  const socketRef = useRef(null)

  useEffect(() => {
    const socket = io('http://localhost:5000', {
      reconnection: true,
      reconnectionDelay: 2000,
      timeout: 5000,
    })
    socketRef.current = socket

    socket.on('connect', () => {
      setConnected(true)
      console.log('[socket] connected')
    })

    socket.on('disconnect', () => {
      setConnected(false)
      console.log('[socket] disconnected')
    })

    socket.on('detection', (ev) => {
      if (!['Human', 'Animal', 'Vehicle'].includes(ev.type)) return
      setEvents(prev => [ev, ...prev].slice(0, 100))
      setCounts(prev => ({ ...prev, [ev.type]: prev[ev.type] + 1 }))
    })

    socket.on('history', (evs) => {
      const valid = (evs || []).filter(e => ['Human','Animal','Vehicle'].includes(e.type))
      setEvents(valid.reverse())
      const c = { Human: 0, Animal: 0, Vehicle: 0 }
      valid.forEach(e => { c[e.type] = (c[e.type] || 0) + 1 })
      setCounts(c)
    })

    return () => socket.disconnect()
  }, [])

  const clearEvents = useCallback(() => {
    setEvents([])
    setCounts({ Human: 0, Animal: 0, Vehicle: 0 })
  }, [])

  return (
    <SocketContext.Provider value={{ connected, events, counts, clearEvents }}>
      {children}
    </SocketContext.Provider>
  )
}

export const useSocket = () => useContext(SocketContext)