import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const supabase = url && key ? createClient(url, key) : null

// Supabase returns errors instead of throwing them; this makes them throw.
export async function run(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

export async function upload(bucket, folder, file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('Files must be 25 MB or smaller.')
  const ext = file.name.split('.').pop().toLowerCase()
  const path = `${folder}/${crypto.randomUUID()}.${ext}`
  await run(supabase.storage.from(bucket).upload(path, file))
  return path
}
export const publicUrl = path => supabase.storage.from('media').getPublicUrl(path).data.publicUrl

// Load data and expose loading, error and reload states.
export function useLoad(fn, deps) {
  const [state, set] = useState({ loading: true })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    fn().then(data => live && set({ data }), error => live && set({ error: error.message }))
    return () => { live = false }
  }, [...deps, tick])
  return { ...state, reload: () => setTick(t => t + 1) }
}

export function Status({ loading, error, empty, children }) {
  if (error) return <p className="card error" role="alert">{error}</p>
  if (loading) return <p className="card muted">Loading…</p>
  return <p className="card muted">{empty || children}</p>
}

export const Logo = () => <a className="logo" href="#/">Flash<span>Q</span></a>

export function Avatar({ user, online }) {
  return (
    <span className={'avatar' + (online ? ' online' : '')}>
      {user?.avatar_url ? <img src={user.avatar_url} alt="" /> : (user?.name || '?')[0].toUpperCase()}
    </span>
  )
}

export const Person = ({ user, online, children }) => (
  <div className="row">
    <a className="row person" href={'#/u/' + user.id}><Avatar user={user} online={online} /><b>{user.name}</b></a>
    <span className="row end">{children}</span>
  </div>
)

export const ago = date => {
  const s = (Date.now() - new Date(date)) / 1000
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  return new Date(date).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
}

// Runs an action and shows the error if it fails.
export const act = fn => fn().catch(e => alert(e.message))
