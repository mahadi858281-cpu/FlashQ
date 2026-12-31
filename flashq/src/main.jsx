import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { supabase, run, useLoad, Logo, Person, Status } from './lib.jsx'
import Auth from './Auth.jsx'
import Feed from './Posts.jsx'
import { Friends, Search, Profile, friendData, friendsOf } from './People.jsx'
import { Messages, Notifications } from './Inbox.jsx'
import Admin from './Admin.jsx'
import Calls from './Calls.jsx'
import './styles.css'

const useRoute = () => {
  const [hash, set] = useState(location.hash)
  useEffect(() => {
    const change = () => { set(location.hash); window.scrollTo(0, 0) }
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  const [, page = '', arg] = hash.split('/')
  return { page, arg }
}

function Shell({ uid }) {
  const { page, arg } = useRoute()
  const [online, setOnline] = useState(new Set())
  const [unread, setUnread] = useState(0)
  const me = useLoad(() => run(supabase.from('profiles').select('*').eq('id', uid).single()), [uid])
  const friends = useLoad(async () => friendsOf(await friendData(uid), uid), [uid, page])

  const role = useLoad(async () => ({ admin: await run(supabase.rpc('is_admin')), banned: await run(supabase.rpc('is_banned')) }), [uid])

  useEffect(() => {
    const count = () => supabase.from('notifications').select('id', { count: 'exact', head: true })
      .eq('read', false).then(({ count }) => setUnread(count || 0))
    count()
    const notes = supabase.channel('notes-' + uid)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: 'user_id=eq.' + uid }, count)
      .subscribe()
    const presence = supabase.channel('online', { config: { presence: { key: uid } } })
    presence.on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(presence.presenceState()))))
      .subscribe(status => status === 'SUBSCRIBED' && presence.track({}))
    return () => { supabase.removeChannel(notes); supabase.removeChannel(presence) }
  }, [uid])

  if (!me.data) return <Status loading={me.loading} error={me.error} />
  const user = me.data

  const search = e => {
    e.preventDefault()
    const term = e.target.q.value.trim()
    if (term) location.hash = '#/search/' + encodeURIComponent(term)
  }
  const views = {
    '': <Feed me={user} />,
    post: <Feed key={arg} me={user} postId={arg} />,
    friends: <Friends me={user} online={online} />,
    u: <Profile key={arg} me={user} userId={arg} online={online} onMeChanged={me.reload} />,
    messages: <Messages me={user} other={arg} online={online} />,
    notifications: <Notifications onSeen={() => setUnread(0)} />,
    admin: <Admin />,
    search: <Search me={user} term={decodeURIComponent(arg || '')} />,
  }
  const nav = [
    ['#/', '🏠', 'Home'], ['#/friends', '👥', 'Friends'], ['#/messages', '💬', 'Messages'],
    ['#/notifications', '🔔', 'Alerts'], ['#/u/' + uid, '👤', 'Profile'],
  ]
  const links = nav.map(([href, icon, label]) => <a key={href} href={href}>
    <span>{icon}{label === 'Alerts' && unread > 0 && <em>{unread}</em>}</span>{label}</a>)

  return <>
    <Calls uid={uid} />
    <header>
      <Logo />
      <form onSubmit={search} role="search"><input name="q" type="search" placeholder="Search FlashQ" aria-label="Search" /></form>
      <a className="chat-link button" href="#/messages" aria-label="Messages">💬</a>
      <button onClick={() => supabase.auth.signOut()}>Log out</button>
    </header>
    <div className="layout">
      <nav className="side">{links}</nav>
      <main className="stack">
        {role.data?.banned && <p className="card error">Your account is suspended. You can't post, comment or send messages.</p>}
        {role.data?.admin && page !== 'admin' && <a className="button" href="#/admin">🛡️ Admin panel</a>}
        {views[page] || views['']}
        <a className="muted small" href="/privacy.html">Privacy policy</a>
      </main>
      <aside className="card stack">
        <h3>Online friends</h3>
        {friends.data?.filter(f => online.has(f.id)).map(f => <Person key={f.id} user={f} online />)}
        {!friends.data?.some(f => online.has(f.id)) && <p className="muted">No friends online.</p>}
      </aside>
    </div>
    <nav className="bottom">
      {links.slice(0, 2)}
      <a href="#/" onClick={() => setTimeout(() => document.querySelector('#composer textarea')?.focus(), 100)}><span>➕</span>Create</a>
      {links.slice(3)}
    </nav>
  </>
}

function App() {
  const [session, setSession] = useState(undefined)
  const [recovering, setRecovering] = useState(new URLSearchParams(location.search).has('recovery'))
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return <Status loading />
  const done = () => { history.replaceState(null, '', '/'); setRecovering(false) }
  // Everything except the sign-in screen needs a session.
  return session && !recovering
    ? <Shell key={session.user.id} uid={session.user.id} />
    : <Auth recovering={recovering && !!session} onRecovered={done} />
}

createRoot(document.getElementById('root')).render(supabase ? <App /> :
  <p className="card">FlashQ isn't connected yet. Copy <b>.env.example</b> to <b>.env</b>, add your Supabase URL and anon key, then restart.</p>)
