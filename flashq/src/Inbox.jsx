import { useEffect, useRef, useState } from 'react'
import { supabase, run, upload, useLoad, act, ago, Avatar, Person, Status } from './lib.jsx'
import { startCall } from './Calls.jsx'
import { friendData, friendsOf } from './People.jsx'

function ChatImage({ path }) {
  const { data } = useLoad(() => run(supabase.storage.from('chat').createSignedUrl(path, 3600)), [path])
  return data ? <img className="media" src={data.signedUrl} alt="Sent image" /> : <span>Image…</span>
}

function Chat({ me, other }) {
  const [messages, setMessages] = useState(null)
  const [error, setError] = useState(null)
  const end = useRef(null)

  useEffect(() => {
    const add = rows => setMessages(old => {
      const map = new Map([...(old || []), ...rows].map(m => [m.id, m]))
      return [...map.values()].sort((a, b) => a.id - b.id)
    })
    const markRead = () => supabase.from('messages').update({ read_at: new Date().toISOString() })
      .match({ sender: other, recipient: me.id }).is('read_at', null).then(() => {})
    const load = () => run(supabase.from('messages').select('*')
      .or(`and(sender.eq.${me.id},recipient.eq.${other}),and(sender.eq.${other},recipient.eq.${me.id})`)
      .order('id', { ascending: false }).limit(100))
      .then(rows => { add(rows); markRead() }, e => setError(e.message))
    const channel = supabase.channel(`chat-${me.id}-${other}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, ({ new: m }) => {
        if (m.sender === other && m.recipient === me.id) { add([m]); markRead() }
        if (m.sender === me.id && m.recipient === other) add([m])
      })
      .subscribe(status => status === 'SUBSCRIBED' && load())
    load()
    return () => { supabase.removeChannel(channel) }
  }, [me.id, other])

  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [messages])

  const send = e => {
    e.preventDefault()
    const form = e.target
    const body = form.body.value.trim()
    const file = form.file.files[0]
    if (!body && !file) return
    act(async () => {
      const message = { recipient: other, body }
      if (file) message.image_path = await upload('chat', `${me.id}/${other}`, file)
      const sent = await run(supabase.from('messages').insert(message).select().single())
      setMessages(old => old?.some(m => m.id === sent.id) ? old : [...(old || []), sent])
      form.reset()
    })
  }

  return (
    <section className="card stack">
      <div className="row">
        <a href="#/messages">← All chats</a>
        <button className="end" onClick={() => startCall(other, false)}>📞 Audio</button>
        <button onClick={() => startCall(other, true)}>📹 Video</button>
      </div>
      <div className="chat">
        {!messages && <Status loading={!error} error={error} />}
        {messages?.length === 0 && <p className="muted">Say hello 👋</p>}
        {messages?.map(m => <div key={m.id} className={'bubble' + (m.sender === me.id ? ' mine' : '')}>
          {m.image_path && <ChatImage path={m.image_path} />}
          {m.body}<div className="small">{ago(m.created_at)}</div>
        </div>)}
        <div ref={end} />
      </div>
      <form className="row wrap" onSubmit={send}>
        <input name="body" placeholder="Type a message 😊" maxLength={4000} />
        <input name="file" type="file" accept="image/*" aria-label="Send image" />
        <button className="primary">Send</button>
      </form>
    </section>
  )
}

export function Messages({ me, other, online }) {
  const { data, loading, error } = useLoad(async () => friendsOf(await friendData(me.id), me.id), [me.id])
  if (other) return <Chat key={other} me={me} other={other} />
  if (!data) return <Status loading={loading} error={error} />
  return <section className="card stack"><h3>Messages</h3>
    {data.map(u => <Person key={u.id} user={u} online={online.has(u.id)}>
      <span className="muted small">{online.has(u.id) ? 'Online' : 'Offline'}</span>
      <a className="button" href={'#/messages/' + u.id}>Chat</a></Person>)}
    {!data.length && <p className="muted">Add friends to start chatting.</p>}
  </section>
}

const TEXT = {
  friend_request: 'sent you a friend request', friend_accept: 'accepted your friend request',
  reaction: 'reacted to your post', comment: 'commented on your post',
  reply: 'replied to your comment', message: 'sent you a message',
}

export function Notifications({ onSeen }) {
  const { data, loading, error } = useLoad(async () => {
    const rows = await run(supabase.from('notifications')
      .select('*,actor_profile:profiles!notifications_actor_fkey(id,name,avatar_url)')
      .order('id', { ascending: false }).limit(50))
    await run(supabase.from('notifications').update({ read: true }).eq('read', false))
    onSeen()
    return rows
  }, [])
  if (!data) return <Status loading={loading} error={error} />
  const link = n => n.post_id ? '#/post/' + n.post_id : n.type === 'message' ? '#/messages/' + n.actor
    : n.type === 'friend_request' ? '#/friends' : '#/u/' + n.actor
  return <section className="card stack"><h3>Notifications</h3>
    {data.map(n => <a key={n.id} className={'row notice' + (n.read ? '' : ' unread')} href={link(n)}>
      <Avatar user={n.actor_profile} />
      <div><b>{n.actor_profile.name}</b> {TEXT[n.type]}<div className="muted small">{ago(n.created_at)}</div></div>
    </a>)}
    {!data.length && <p className="muted">Nothing new yet.</p>}
  </section>
}
