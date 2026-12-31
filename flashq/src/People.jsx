import { useState } from 'react'
import { supabase, run, upload, publicUrl, useLoad, act, Avatar, Person, Status } from './lib.jsx'
import Feed from './Posts.jsx'

const PERSON = '(id,name,avatar_url)'

export async function friendData(id) {
  return run(supabase.from('friendships')
    .select(`id,status,requester,addressee,a:profiles!friendships_requester_fkey${PERSON},b:profiles!friendships_addressee_fkey${PERSON}`)
    .or(`requester.eq.${id},addressee.eq.${id}`))
}
export const friendsOf = (rows, id) => rows.filter(r => r.status === 'accepted').map(r => r.requester === id ? r.b : r.a)

export function FriendButton({ me, userId, rows, reload }) {
  const row = rows.find(r => (r.requester === me.id && r.addressee === userId) || (r.addressee === me.id && r.requester === userId))
  const table = () => supabase.from('friendships')
  const go = query => act(async () => { await run(query()); reload() })
  if (userId === me.id) return null
  if (!row) return <button className="primary" onClick={() => go(() => table().insert({ addressee: userId }))}>Add friend</button>
  if (row.status === 'accepted') return <>
    <a className="button primary" href={'#/messages/' + userId}>Message</a>
    <button onClick={() => confirm('Remove this friend?') && go(() => table().delete().eq('id', row.id))}>Unfriend</button>
  </>
  if (row.requester === me.id) return <button onClick={() => go(() => table().delete().eq('id', row.id))}>Cancel request</button>
  return <>
    <button className="primary" onClick={() => go(() => table().update({ status: 'accepted' }).eq('id', row.id))}>Accept</button>
    <button onClick={() => go(() => table().delete().eq('id', row.id))}>Decline</button>
  </>
}

export function Friends({ me, online }) {
  const { data, loading, error, reload } = useLoad(async () => {
    const [rows, people] = await Promise.all([
      friendData(me.id),
      run(supabase.from('profiles').select('id,name,avatar_url').neq('id', me.id).order('created_at', { ascending: false }).limit(50)),
    ])
    return { rows, people }
  }, [me.id])
  if (!data) return <Status loading={loading} error={error} />
  const { rows, people } = data
  const known = new Set(rows.flatMap(r => [r.requester, r.addressee]))
  const list = (title, users, empty) => (
    <section className="card stack"><h3>{title}</h3>
      {users.map(u => <Person key={u.id} user={u} online={online.has(u.id)}>
        <FriendButton me={me} userId={u.id} rows={rows} reload={reload} /></Person>)}
      {!users.length && <p className="muted">{empty}</p>}
    </section>
  )
  return <div className="stack">
    {list('Friend requests', rows.filter(r => r.status === 'pending' && r.addressee === me.id).map(r => r.a), 'No new requests.')}
    {list('Your friends', friendsOf(rows, me.id), 'No friends yet.')}
    {list('People you may know', people.filter(p => !known.has(p.id)).slice(0, 10), 'No suggestions right now.')}
  </div>
}

export function Search({ me, term }) {
  const { data, loading, error } = useLoad(async () => {
    const like = `%${term.replace(/[%_\\]/g, '\\$&')}%`
    const [people, posts] = await Promise.all([
      run(supabase.from('profiles').select('id,name,avatar_url').ilike('name', like).limit(20)),
      run(supabase.from('posts').select('id,body,author:profiles!posts_author_fkey(name)').ilike('body', like).order('id', { ascending: false }).limit(20)),
    ])
    return { people, posts }
  }, [term])
  if (!data) return <Status loading={loading} error={error} />
  return <div className="stack">
    <section className="card stack"><h3>People</h3>
      {data.people.map(u => <Person key={u.id} user={u} />)}
      {!data.people.length && <p className="muted">No people found.</p>}</section>
    <section className="card stack"><h3>Posts</h3>
      {data.posts.map(p => <a key={p.id} href={'#/post/' + p.id}><b>{p.author.name}</b>: {p.body.slice(0, 100)}</a>)}
      {!data.posts.length && <p className="muted">No posts found.</p>}</section>
  </div>
}

export function Profile({ me, userId, online, onMeChanged }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const { data, loading, error, reload } = useLoad(async () => {
    const [user, rows, mine, photos] = await Promise.all([
      run(supabase.from('profiles').select('*').eq('id', userId).single()),
      friendData(userId), friendData(me.id),
      run(supabase.from('posts').select('id,media_url').eq('author', userId).eq('media_type', 'image').order('id', { ascending: false }).limit(9)),
    ])
    return { user, rows, mine, photos }
  }, [userId])
  if (!data) return <Status loading={loading} error={error} />
  const { user, rows, mine, photos } = data
  const own = userId === me.id

  async function save(e) {
    e.preventDefault()
    const form = e.target
    setBusy(true)
    await act(async () => {
      const patch = {}
      for (const k of ['name', 'bio', 'location', 'education', 'work']) patch[k] = form[k].value.trim()
      patch.gender = form.gender.value || null
      for (const k of ['avatar', 'cover']) {
        const file = form[k].files[0]
        if (file) patch[k + '_url'] = publicUrl(await upload('media', me.id, file))
      }
      await run(supabase.from('profiles').update(patch).eq('id', me.id))
      setEditing(false); reload(); onMeChanged()
    })
    setBusy(false)
  }
  const friends = friendsOf(rows, userId)

  return <div className="stack">
    <section className="card profile">
      <div className="cover" style={user.cover_url ? { backgroundImage: `url("${user.cover_url}")` } : null} />
      <Avatar user={user} online={online.has(user.id)} />
      <h2>{user.name}</h2>
      {user.bio && <p>{user.bio}</p>}
      <p className="muted">{[user.gender, user.work, user.education, user.location].filter(Boolean).join(' · ')}</p>
      <div className="row wrap center">
        {own ? <button onClick={() => setEditing(!editing)}>{editing ? 'Cancel' : 'Edit profile'}</button>
          : <FriendButton me={me} userId={userId} rows={mine} reload={reload} />}
      </div>
    </section>
    {editing && <form className="card stack" onSubmit={save}>
      <label>Name<input name="name" defaultValue={user.name} required maxLength={80} /></label>
      <label>Bio<textarea name="bio" defaultValue={user.bio || ''} maxLength={300} /></label>
      <label>Gender<select name="gender" defaultValue={user.gender || ''}>
        <option value="">Not specified</option><option>Male</option><option>Female</option>
      </select></label>
      <label>Location<input name="location" defaultValue={user.location || ''} /></label>
      <label>Education<input name="education" defaultValue={user.education || ''} /></label>
      <label>Work<input name="work" defaultValue={user.work || ''} /></label>
      <label>Profile picture<input name="avatar" type="file" accept="image/*" /></label>
      <label>Cover photo<input name="cover" type="file" accept="image/*" /></label>
      <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button>
    </form>}
    <section className="card stack"><h3>Friends ({friends.length})</h3>
      {friends.slice(0, 8).map(u => <Person key={u.id} user={u} />)}</section>
    {photos.length > 0 && <section className="card stack"><h3>Photos</h3>
      <div className="gallery">{photos.map(p => <a key={p.id} href={'#/post/' + p.id}><img src={p.media_url} alt="" /></a>)}</div></section>}
    <Feed me={me} userId={userId} />
  </div>
}
