import { useState } from 'react'
import { supabase, run, Logo } from './lib.jsx'

export default function Auth({ recovering, onRecovered }) {
  const [mode, setMode] = useState('login')
  const [msg, setMsg] = useState({})
  const [busy, setBusy] = useState(false)
  const view = recovering ? 'reset' : mode

  async function submit(e) {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.target))
    setBusy(true); setMsg({})
    try {
      if (view === 'login') await run(supabase.auth.signInWithPassword({ email: f.email, password: f.password }))
      if (view === 'signup') {
        const data = await run(supabase.auth.signUp({
          email: f.email, password: f.password,
          options: { data: { name: f.name, phone: f.phone }, emailRedirectTo: location.origin },
        }))
        if (!data.session) setMsg({ ok: 'Check your email to confirm your account, then log in.' })
      }
      if (view === 'forgot') {
        await run(supabase.auth.resetPasswordForEmail(f.email, { redirectTo: location.origin + '/?recovery=1' }))
        setMsg({ ok: 'If that email has an account, a reset link is on its way.' })
      }
      if (view === 'reset') {
        await run(supabase.auth.updateUser({ password: f.password }))
        onRecovered()
      }
    } catch (err) { setMsg({ error: err.message }) }
    setBusy(false)
  }

  const go = next => () => { setMode(next); setMsg({}) }
  const title = { login: 'Log in', signup: 'Create account', forgot: 'Recover account', reset: 'Set a new password' }[view]

  return (
    <div className="landing">
      <section>
        <Logo />
        <h1>Connect With Trust</h1>
        <p>Connect. Share. Discover.</p>
        <ul>
          <li>Share posts, photos and videos</li>
          <li>Choose who sees them: everyone or friends</li>
          <li>Chat privately with your friends</li>
        </ul>
      </section>
      <form className="card stack" onSubmit={submit} key={view}>
        <h2>{title}</h2>
        {view === 'signup' && <>
          <input name="name" placeholder="Full name" autoComplete="name" required maxLength={80} />
          <input name="phone" type="tel" placeholder="Phone number" autoComplete="tel" required />
        </>}
        {view !== 'reset' && <input name="email" type="email" placeholder="Email" autoComplete="email" required />}
        {view !== 'forgot' && <input name="password" type="password" minLength={8} required
          placeholder={view === 'login' ? 'Password' : 'New password (8+ characters)'}
          autoComplete={view === 'login' ? 'current-password' : 'new-password'} />}
        {msg.error && <p className="error" role="alert">{msg.error}</p>}
        {msg.ok && <p role="status">{msg.ok}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : title}</button>
        {view === 'login' && <>
          <button type="button" className="link" onClick={go('forgot')}>Forgot password?</button>
          <button type="button" onClick={go('signup')}>Create new account</button>
        </>}
        {(view === 'signup' || view === 'forgot') && <button type="button" className="link" onClick={go('login')}>Back to log in</button>}
        <a className="muted small" href="/privacy.html">Privacy policy</a>
      </form>
    </div>
  )
}
